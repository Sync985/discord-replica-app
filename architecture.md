# System Architecture

This document summarizes the architecture and data flows described in [README.md](./README.md) and reflected in the application source. The diagrams use Mermaid; render them in a Markdown viewer that supports Mermaid.

## System overview

```mermaid
flowchart LR
    Browser["Browser client<br/>React + Vite"]

    subgraph APIs["Express API services"]
        Auth["Auth API<br/>:3000"]
        User["User API<br/>:3001"]
        Server["Server API<br/>:3002"]
        Channel["Channel API + Socket.IO gateway<br/>:3003"]
        Role["Role API<br/>:3004"]
    end

    MySQL[("MySQL<br/>Prisma-managed user, account,<br/>server, role, channel data")]
    Mongo[("MongoDB replica set<br/>memberships, channel access,<br/>conversations, messages, outbox")]
    Kafka[["Kafka topics"]]
    Outbox["Channel API outbox publisher"]
    SocketConsumer["Channel API Kafka consumer"]
    Peer["Other call participants<br/>WebRTC peer-to-peer audio"]

    Browser -->|"HTTP (JWT on protected routes)"| Auth
    Browser -->|"HTTP (JWT on protected routes)"| User
    Browser -->|"HTTP (JWT on protected routes)"| Server
    Browser -->|"HTTP (JWT on protected routes)"| Channel
    Browser -->|"HTTP (JWT on protected routes)"| Role
    Browser <-->|"Socket.IO events and voice signaling"| Channel

    Auth --> MySQL
    User --> MySQL
    Server --> MySQL
    Channel --> MySQL
    Role --> MySQL

    User --> Mongo
    Server --> Mongo
    Channel --> Mongo
    Role --> Mongo

    Channel -->|"message outbox records"| Mongo
    Outbox -->|"poll and claim pending events"| Mongo
    Outbox -->|"publish message events"| Kafka
    Server -->|"publish lifecycle events after writes"| Kafka
    Channel -->|"publish lifecycle events after writes"| Kafka
    Kafka --> SocketConsumer
    SocketConsumer -->|"emit to authorized user/server/channel/DM rooms"| Channel

    Browser <-->|"WebRTC media; not relayed by API"| Peer
    Browser -->|"WebRTC offer/answer/ICE via Socket.IO"| Channel
```

The browser uses HTTP for API operations and message history. It connects to the Channel API's Socket.IO gateway for live events and call signaling; it does not connect directly to Kafka. MySQL is accessed through Prisma. MongoDB is used for relationship documents and chat data, and its replica-set configuration enables message transactions.

## Persistent data responsibilities

| Store | Data |
| --- | --- |
| MySQL | User profiles and accounts, servers, roles, and channels (see [prisma/schema.prisma](./prisma/schema.prisma)). |
| MongoDB | Server memberships and embedded channel access/role assignments, direct-message conversations, messages and attachments, and the message-event outbox (see [services/mongo/models.js](./services/mongo/models.js)). |
| Kafka | Asynchronous message and server/channel lifecycle events used by the Socket.IO event relay. Kafka is not the source of truth for message history. |

The included [erdplus.png](./erdplus.png) provides a relational data-model reference; the Prisma schema is the source for the SQL models.

## Request and authentication flow

1. The client calls the relevant service directly; the service URLs default to `localhost:3000` through `localhost:3004` in [client/src/api.js](./client/src/api.js).
2. The Auth API registers and authenticates users and issues JWTs. The client stores the token and includes it in subsequent API requests.
3. Protected API routes validate the token and service-specific permissions, then invoke service logic. Check individual routes for the exact policy.
4. Services read or write MySQL through Prisma, MongoDB through Mongoose, or both where an entity spans stores.
5. The client receives the HTTP response. Chat history is read from MongoDB through the Channel API.

## Message creation and live delivery

```mermaid
sequenceDiagram
    participant UI as Browser client
    participant API as Channel API
    participant DB as MongoDB
    participant Publisher as Outbox publisher
    participant K as Kafka
    participant Relay as Socket.IO event consumer
    participant Recipients as Connected room clients

    UI->>API: POST message (HTTP + JWT)
    API->>DB: Transaction: save message + outbox event<br/>(and update conversation for DM)
    DB-->>API: Commit
    API-->>UI: Created message
    Publisher->>DB: Claim pending outbox event
    Publisher->>K: Publish event
    Publisher->>DB: Mark delivered
    K-->>Relay: Consume event
    Relay-->>Recipients: Emit Socket.IO event to target room
    UI->>API: GET message history after connect/reconnect
    API->>DB: Read messages
    DB-->>UI: Current persisted history
```

Message creation, its outbox event, and the direct-message conversation update are committed together in MongoDB. Kafka publication happens asynchronously after commit, so the HTTP response does not wait for live delivery. The publisher retries failed sends with backoff; publication is at-least-once, so consumers should deduplicate by `eventID` or message ID. Attachments are stored with MongoDB messages, while Kafka events include attachment metadata rather than file data. The client reloads history over HTTP after reconnecting to recover missed live events.

## Server and channel lifecycle events

```mermaid
flowchart LR
    Request["Client lifecycle request"] --> API["Server API or Channel API"]
    API --> Store[("MySQL and/or MongoDB")]
    Store -->|"operation succeeds"| Publish["Publish lifecycle event to Kafka"]
    Publish --> Relay["Channel API Kafka consumer"]
    Relay --> Rooms["Socket.IO user/server rooms"]
    Rooms --> Client["Connected clients"]
```

Unlike message events, these lifecycle events are published after the database operation and are not written to the MongoDB outbox. A Kafka publishing failure is therefore reported by the API and is not transactionally retried. Server membership and channel access data are stored in MongoDB; server/channel records are stored in MySQL.

## Voice call flow

```mermaid
sequenceDiagram
    participant A as Browser participant A
    participant Gateway as Channel API Socket.IO gateway
    participant B as Browser participant B

    A->>Gateway: Join channel or DM voice room (JWT-authenticated)
    Gateway->>Gateway: Check channel access or DM membership
    Gateway-->>A: Existing participants
    Gateway-->>B: Participant joined
    A->>Gateway: WebRTC offer/answer/ICE signal
    Gateway->>B: Relay signal to participant in same call
    A->>B: Peer-to-peer audio via WebRTC
    B->>A: Peer-to-peer audio via WebRTC
```

The gateway keeps voice-room membership in memory. Audio is not stored or relayed by the API. The current gateway assumes one Channel API instance; deployments with multiple instances need a shared Socket.IO adapter. A TURN service may be needed for peers that cannot connect directly, and the full-mesh topology is intended for small calls.

## Local deployment

`docker compose up --build` runs the five APIs, MySQL, MongoDB configured as a single-node replica set, Kafka, and Kafka UI. Migrations and Kafka topic setup are startup dependencies. The single-node database and Kafka setup is intended for local development rather than high availability. See [README.md](./README.md) for environment variables, ports, startup commands, and additional deployment notes.

## Chatbot project-review prompt

Copy and use the following prompt with a chatbot that can inspect this repository:

> Act as a careful senior engineer reviewing this project. Review the repository read-only; do not edit files or apply fixes.
>
> Start by reading `README.md` and `architecture.md`. Then inspect the relevant implementation, tests, configuration, and schemas before drawing conclusions. Treat documentation as a guide, not proof: verify architectural and behavioral claims against the source, and clearly call out meaningful mismatches between docs and implementation.
>
> Trace the main user flows end to end: authentication and JWT use; user/server/channel/role operations; channel and direct messages; Kafka outbox publication and Socket.IO delivery; reconnection/history recovery; voice-room authorization and WebRTC signaling; and local Docker startup, database migrations, and service health.
>
> Look for concrete, actionable defects affecting correctness, authorization, data integrity, reliability, maintainability, performance, tests, or deployment. Do not report style preferences, hypothetical concerns without a demonstrated path, or README limitations as defects unless the implementation contradicts them or the impact is not adequately disclosed.
>
> For each finding, provide:
> - Severity (`Critical`, `High`, `Medium`, or `Low`) and confidence (1–10).
> - Exact file path and line range, plus the relevant symbol or configuration.
> - A concise explanation of the triggering conditions, impact, and why the current behavior is incorrect or risky.
> - A specific, minimal remediation.
>
> Rank findings by severity, then confidence. Avoid duplicates. Separate confirmed findings from unanswered questions and documented limitations. If no actionable issues are found, say so. Report which tests or checks you actually ran and their results; do not imply that unrun checks passed. Do not expose secrets or reproduce sensitive values.
>
> Format the response with a short executive summary, a prioritized findings table, supporting details, and validation performed. Keep the review focused on evidence from this repository.
