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

    Browser -->|"HTTP (JWT where enforced; see gaps below)"| Auth
    Browser -->|"HTTP (JWT where enforced; see gaps below)"| User
    Browser -->|"HTTP (JWT where enforced; see gaps below)"| Server
    Browser -->|"HTTP (JWT where enforced; see gaps below)"| Channel
    Browser -->|"HTTP (JWT where enforced; see gaps below)"| Role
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
    SocketConsumer -->|"emit to joined user/server/channel/DM rooms"| Channel

    Browser <-->|"WebRTC media; not relayed by API"| Peer
    Browser -->|"WebRTC offer/answer/ICE via Socket.IO"| Channel
```

The browser uses HTTP for API operations and message history. It connects to the Channel API's Socket.IO gateway for live events and call signaling; it does not connect directly to Kafka. MySQL is accessed through Prisma. MongoDB is used for relationship documents and chat data, and its replica-set configuration enables message transactions.

## Technology stack

| Layer | Technologies in this repository |
| --- | --- |
| Browser | React 18, Vite 8, JavaScript/JSX, Fetch API, `socket.io-client` 4.8 |
| API | Node.js 22 container images, Express 5, JSON Web Tokens (`jsonwebtoken`), Socket.IO 4.8 |
| Relational persistence | MySQL 8 in Compose, Prisma 6 schema/client and SQL migrations |
| Document persistence | MongoDB replica set in Compose, Mongoose 9; MongoDB sessions are used for message/outbox transactions |
| Event transport | Kafka 3.9.1 in Compose, KafkaJS 2.2 |
| Local orchestration | Docker Compose, MySQL/MongoDB/Kafka/Kafka UI containers |

Dependency versions listed in `package.json` use semver ranges; the versions in this table describe declared major/minor lines or the explicit Compose image tags, not a lockfile guarantee.

## Code navigation

Follow a request from the browser surface to its route, service logic, persistence, and event relay. The table lists the main ownership boundaries; `services/*/index.js` files are the process entry points.

| Concern | Files | Responsibility and handoff |
| --- | --- | --- |
| Browser bootstrap and session | [client/index.html](./client/index.html), [client/vite.config.js](./client/vite.config.js), [client/src/main.jsx](./client/src/main.jsx), [client/src/App.jsx](./client/src/App.jsx), [client/src/AuthContext.jsx](./client/src/AuthContext.jsx) | Vite serves `index.html`, which loads `main.jsx`; React chooses the app/auth screen, stores token/user in local storage, and opens the authenticated Socket.IO connection. |
| Browser HTTP client | [client/src/api.js](./client/src/api.js) | Select service base URL, attach the bearer token, encode request bodies, and expose auth/user/server/channel/role API wrappers. |
| Login and registration UI | [client/src/pages/AuthPage.jsx](./client/src/pages/AuthPage.jsx) | Collect credentials/profile fields and pass the Auth API response to `AuthContext.login`. |
| Main workspace and navigation | [client/src/pages/MainApp.jsx](./client/src/pages/MainApp.jsx), [client/src/components/ServerRail.jsx](./client/src/components/ServerRail.jsx), [client/src/components/ChannelSidebar.jsx](./client/src/components/ChannelSidebar.jsx), [client/src/components/MemberList.jsx](./client/src/components/MemberList.jsx) | Select servers, channels, voice channels, and DMs; issue corresponding requests; listen for lifecycle events to refresh visible UI. |
| Messages and voice UI | [client/src/components/MessagePane.jsx](./client/src/components/MessagePane.jsx), [client/src/components/VoiceCall.jsx](./client/src/components/VoiceCall.jsx) | Load/send/edit/delete messages, join authorized Socket.IO rooms, recover the newest history on reconnect, acquire microphone media, and negotiate peer connections. |
| Shared HTTP/JWT/server lifecycle | [services/common/http.js](./services/common/http.js), [services/common/start.js](./services/common/start.js), [services/common/domain.js](./services/common/domain.js), [services/common/env.js](./services/common/env.js) | Configure Express middleware/error handling, verify JWTs, connect dependencies, apply shared membership/creator checks, load root environment configuration, and handle shutdown. |
| Auth API | [services/auth/routes.js](./services/auth/routes.js), [services/auth/service.js](./services/auth/service.js), [services/auth/index.js](./services/auth/index.js) | Validate auth request fields, hash/verify passwords, transact user/account registration through Prisma, issue JWTs, and start port 3000. |
| User API | [services/user/routes.js](./services/user/routes.js), [services/user/service.js](./services/user/service.js), [services/user/index.js](./services/user/index.js) | Serve profiles and clean MongoDB membership references on account deletion; currently has the auth gaps described in the README. |
| Server API | [services/server/routes.js](./services/server/routes.js), [services/server/service.js](./services/server/service.js), [services/server/index.js](./services/server/index.js) | Apply route-level policies, read/write MySQL server records and MongoDB membership documents, then publish lifecycle events to Kafka. |
| Channel API and gateway | [services/channel/routes.js](./services/channel/routes.js), [services/channel/service.js](./services/channel/service.js), [services/channel/socket.js](./services/channel/socket.js), [services/channel/index.js](./services/channel/index.js) | Manage channels, access lists, messages, DMs and message transactions; authorize Socket.IO room joins and voice signaling; start the gateway and background messaging workers. |
| Role API | [services/role/routes.js](./services/role/routes.js), [services/role/service.js](./services/role/service.js), [services/role/index.js](./services/role/index.js) | Store role definitions in MySQL and role IDs on MongoDB server members; current missing route authentication is documented in the README. |
| MongoDB document models | [services/mongo/models.js](./services/mongo/models.js), [services/connection/config.js](./services/connection/config.js) | Define membership, channel-access, conversation, message and outbox schemas; connect Mongoose to the configured MongoDB replica set. |
| Kafka publication and relay | [services/kafka/topics.js](./services/kafka/topics.js), [services/kafka/producer.js](./services/kafka/producer.js), [services/kafka/outbox.js](./services/kafka/outbox.js), [services/kafka/socket-consumer.js](./services/kafka/socket-consumer.js), [services/kafka/admin.js](./services/kafka/admin.js) | Name topics, publish keyed events, claim/retry message outbox records, relay consumed events to Socket.IO rooms, and create topics for local deployment. |
| Kafka sample helpers | [services/kafka/index.js](./services/kafka/index.js), [services/kafka/consumer.js](./services/kafka/consumer.js) | `index.js` currently provides broker-list normalization; its sample producer/consumer runner is commented out. `consumer.js` defines a helper class but is not wired into the main service flow. |
| SQL schema and migrations | [prisma/schema.prisma](./prisma/schema.prisma), [prisma/migrations/](./prisma/migrations/) | Define MySQL models and the versioned schema changes applied by Prisma Migrate. |
| Runtime and test configuration | [docker-compose.yml](./docker-compose.yml), [package.json](./package.json), [scripts/start-services.js](./scripts/start-services.js), [test/services.test.js](./test/services.test.js), [services/migrate/Dockerfile](./services/migrate/Dockerfile), [services/auth/Dockerfile](./services/auth/Dockerfile) | Wire local containers/dependencies/health checks, expose npm commands, launch all API child processes outside Compose, and exercise selected route/service/socket behavior. Compose's `migrate` service builds the Auth Dockerfile and runs `prisma migrate deploy`; the separate migrate Dockerfile is not selected by Compose. The Auth container command also runs migrations before starting Auth. |

## Function-level flow map

This map follows concrete function calls/imports rather than only naming the owning files. Names in parentheses are local callbacks or route handlers, not exported API functions.

### Process startup and shutdown

```text
npm start
  -> scripts/start-services.js (top-level child-process launcher)
     -> spawn node services/<auth|user|server|channel|role>/index.js
        -> each service entry point calls startService({...})
           -> connectMongo() when mongo: true
           -> initialize() for Kafka/model setup, when provided
           -> createApp(router, options)
           -> configureServer(server, serviceContext), when provided
           -> server.listen(...)
```

`start-services.js` does not export a `startServices()` function: it creates one child per API process at module startup. Each entry module calls the shared `startService()` function from [services/common/start.js](./services/common/start.js). Its options form the extension points:

```js
startService({
  router,
  port,
  mongo: true,
  initialize: async () => ({ stop, context }),
  configureServer: (server, context) => stopServer,
});
```

The `initialize()` return value supplies shared state (for example, the Channel API's Kafka producer) and a `stop` callback. `configureServer()` can configure `server.app.locals` and returns a server-worker shutdown callback. On shutdown, `startService()` closes Socket.IO/HTTP first, then calls the configured server cleanup, the initializer cleanup, and finally disconnects Mongoose where enabled. The `start:auth`, `start:channel`, etc. scripts start one service directly; `npm start` starts all five through the child-process launcher.

### Channel message outbox pipeline

| Order | Function / caller | File | Handoff |
| ---: | --- | --- | --- |
| 1 | `MessagePane.sendMessage()` | [client/src/components/MessagePane.jsx](./client/src/components/MessagePane.jsx) | Chooses channel or DM send wrapper and supplies content/attachments. |
| 2 | `channelApi.sendMessage()` / `channelApi.sendDMMessage()` → `request()` | [client/src/api.js](./client/src/api.js) | Builds HTTP request and attaches local JWT. |
| 3 | POST route handler | [services/channel/routes.js](./services/channel/routes.js) | Calls `createChannelMessage()` or `createDirectMessage()`. |
| 4 | `createChannelMessage()` / `createDirectMessage()` | [services/channel/service.js](./services/channel/service.js) | Validates access/attachments, starts a Mongoose session, writes the message, and invokes `enqueueMessageEvent(session, ...)`; DM also updates conversation time. |
| 5 | `enqueueMessageEvent()` (internal) | [services/channel/service.js](./services/channel/service.js) | Creates an `OutboxEvent` with event ID, topic, key, and payload using the same MongoDB transaction session. |
| 6 | `startOutboxPublisher()` → polling `poll()` → `claimNextEvent()` | [services/kafka/outbox.js](./services/kafka/outbox.js) | The Channel API starts this background worker during startup. Every second it checks MongoDB for events waiting to publish, or events whose worker lock timed out. |
| 7 | `publishEvent()` → `sendMessageProducer()` | [services/kafka/outbox.js](./services/kafka/outbox.js), [services/kafka/producer.js](./services/kafka/producer.js) | Publishes JSON to the saved topic/key; marks success delivered or schedules a retry on failure. |
| 8 | `startMessageEventConsumer()` → `consumeEvents()` → `relaySocketEvent()` | [services/kafka/socket-consumer.js](./services/kafka/socket-consumer.js) | Subscribes to message/lifecycle topics, decodes JSON, selects Socket.IO event/rooms, and emits. |
| 9 | `MessagePane` Socket.IO handler | [client/src/components/MessagePane.jsx](./client/src/components/MessagePane.jsx) | Filters by target room and merges sent/updated messages or removes deleted ones. |

### Browser-side send and live-update code

The browser does not publish to Kafka and does not display a locally fabricated optimistic message. `sendMessage()` waits for the HTTP API response, then merges the returned persisted message into React state. Independently, the Socket.IO handler merges Kafka-delivered events into the same state:

```js
// client/src/components/MessagePane.jsx (abridged from sendMessage)
const uploadAttachments = attachments.map(({ name, type, size, data, path }) => ({
  name, type, size, data, path,
}));

const msg = target.type === "channel"
  ? await channelApi.sendMessage(target.id, content, uploadAttachments)
  : await channelApi.sendDMMessage(target.id, content, uploadAttachments);

setMessages(previous => mergeMessages(previous, [msg]));
```

The API wrapper in `client/src/api.js` serializes the payload and calls `fetch`; it reads the JWT from local storage and adds it to the request headers. On a non-success status, `request()` throws an error for `sendMessage()` to show to the user.

The same component subscribes to the room's Socket.IO message stream. The event may arrive before or after the HTTP response; `mergeMessages()` keys messages by MongoDB `_id`, so either order converges on one displayed message:

```js
// client/src/components/MessagePane.jsx (abridged from handleMessageEvent)
const handleMessageEvent = event => {
  if (event?.room?.type !== room.type || event.room.id !== room.id) return;

  const message = event.message?._id
    ? event.message
    : { ...event.message, _id: event.message?.id ?? event.messageID };

  if (event.eventType === "message.sent" || event.eventType === "message.updated") {
    setMessages(previous => mergeMessages(previous, [message]));
  } else if (event.eventType === "message.deleted") {
    setMessages(previous => previous.filter(item => item._id !== event.messageID));
  }
};
```

The browser establishes this Socket.IO connection in [client/src/AuthContext.jsx](./client/src/AuthContext.jsx), passing `{ auth: { token } }`. `MessagePane` joins the selected channel/DM room on `connect`; after a successful join acknowledgment it reloads history over HTTP. This recovery query currently returns only the newest 50 messages, not every message missed while offline.

```mermaid
sequenceDiagram
    actor User
    participant UI as MessagePane React state
    participant HTTP as api.js / Channel HTTP route
    participant Mongo as Message + Outbox transaction
    participant Publisher as Outbox publisher
    participant Kafka
    participant Relay as Kafka Socket.IO consumer
    participant Socket as MessagePane Socket.IO handler

    User->>UI: Click Send
    UI->>HTTP: sendMessage() -> channelApi.sendMessage() or sendDMMessage()
    HTTP->>Mongo: Create message and outbox event
    Mongo-->>HTTP: Commit
    HTTP-->>UI: HTTP response with saved message
    UI->>UI: mergeMessages(saved message)
    Mongo-->>Publisher: Pending OutboxEvent
    Publisher->>Kafka: Publish message-sent event
    Kafka-->>Relay: Consume event
    Relay-->>Socket: Emit message:event to joined room
    Socket->>UI: mergeMessages(event message) by _id
```

Core outbox code, abridged from the implementation:

```js
// services/channel/service.js
await session.withTransaction(async () => {
  const [message] = await Message.create([messageData], { session });
  await enqueueMessageEvent(session, "message.sent", message);
});

// services/kafka/outbox.js
await sendMessageProducer(event.payload, event.topic, producer, event.key);
await OutboxEvent.updateOne(
  { _id: event._id, status: "processing" },
  { $set: { status: "delivered", deliveredAt: new Date() } },
);
```

`OutboxEvent` is the Mongo model exported from [services/mongo/models.js](./services/mongo/models.js); it is not itself a producer. `enqueueMessageEvent()` persists an event record. `startOutboxPublisher()` later claims that record and calls the Kafka producer. This distinction is the transactional boundary: message + outbox are committed in MongoDB; Kafka publication happens afterward and is at-least-once.

The Channel entry point wires the moving parts together:

```js
// services/channel/index.js (abridged)
const producer = new KafkaProducer("channel-service", brokers).createProducer();
await producer.connect();
const stopOutboxPublisher = startOutboxPublisher(producer, {
  initiallyConnected: true,
});
// configureServer:
attachChannelSocketHandlers(server.io);
return startMessageEventConsumer(server.io, brokers);
```

In the actual module, producer setup and model initialization live in `initialize()`, which returns `{ stop, context: { producer } }`. `configureServer()` receives that context, installs Socket.IO handlers, assigns the channel lifecycle publisher, starts the Kafka event consumer, and returns its stop function.

### Lifecycle events use a different path

Server and channel lifecycle events do **not** enter `OutboxEvent`:

```text
server/routes.js handler
  -> req.app.locals.publishServerEvent(...)
     -> function assigned in services/server/index.js configureServer()
        -> sendMessageProducer(event, topic, producer, key)
           -> Kafka

channel/routes.js handler
  -> req.app.locals.publishChannelEvent(...)
     -> function assigned in services/channel/index.js configureServer()
        -> sendMessageProducer(event, addChannelTopic | deleteChannelTopic, producer, key)
           -> Kafka
```

The receiver path is shared: `startMessageEventConsumer()` subscribes to the lifecycle topics alongside `message-sent`; `consumeEvents()` parses each record; `relaySocketEvent()` emits `server:event` or `channel:event` to the event's server/user room(s). Because lifecycle publication occurs after the database operation and has no outbox retry, a publish failure can return an error after the write has already succeeded.

### Socket room authorization and voice function chain

```text
AuthContext effect
  -> io(channelApiUrl, { auth: { token } })
     -> common/http.js Socket.IO middleware: verifyToken(), populate socket.data.auth
        -> channel/socket.js attachChannelSocketHandlers(io)
           -> "room:join" callback:
                getChannel() + assertChannelAccess()
                OR requireConversationMember()
                OR requireServerMember()
                -> socket.join(room)
           -> "voice:join" callback:
                validate voice channel + channel access, or DM membership
                -> voiceRooms Map update
           -> "voice:signal" callback:
                verify sender and recipient are members of same in-memory call
                -> io.to(recipientSocketID).emit("voice:signal", ...)
```

`attachChannelSocketHandlers()` is installed by Channel `configureServer()`. The browser call UI is in `VoiceCall.jsx`; it calls `getUserMedia()`, creates `RTCPeerConnection`s, and sends offers/answers/ICE through Socket.IO. The server relays signaling only; browser peers exchange audio directly. Current room membership is checked on join and held in process memory, so revocation does not automatically invoke a server-side leave.

### Files outside the active app path

These files are present in the repository but are not part of the described React/microservice runtime:

| File | Current role |
| --- | --- |
| [app.js](./app.js) and [db.js](./db.js) | Generic CommonJS Express/Mongoose examples; the npm service scripts launch `services/*/index.js` instead. `package.json` names `db.js` as its `main`, but no declared start script invokes that entry point. |
| [Dockerfile.js](./Dockerfile.js) | A root-level Dockerfile-like sample; Compose selects the service-specific Dockerfiles, not this file. |
| [client/src/main.ts](./client/src/main.ts), [client/src/counter.ts](./client/src/counter.ts), [client/src/style.css](./client/src/style.css) | Vite/TypeScript starter artifacts. The active HTML entry loads `client/src/main.jsx`; the starter TypeScript entry is not used by the React app. |
| [services/kafka/index.js](./services/kafka/index.js) sample runner | The active sample runner code is commented out. Consequently, `npm run start:kafka` currently exits after loading the module rather than running a Kafka producer/consumer demo. |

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
3. Routes that install `requireAuth` validate the token and then apply service-specific permissions. Protection is inconsistent: user list/profile reads and server detail reads are unauthenticated, while the user, role, and channel authorized-member handlers that expect `req.auth` omit the middleware and can fail with server errors. See [README.md](./README.md#known-implementation-gaps) for the current route-level gaps.
4. Services read or write MySQL through Prisma, MongoDB through Mongoose, or both where an entity spans stores.
5. The client receives the HTTP response. Chat history is read from MongoDB through the Channel API.

The Auth API currently issues two-hour tokens. The README previously described one-hour tokens; the implementation is the source of truth until the policy and code are aligned.

The API `/health` endpoints only report that the HTTP process responds. They do not probe MySQL, MongoDB, or Kafka, so a healthy status does not establish that dependent operations will succeed.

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

Message creation, its outbox event, and the direct-message conversation update are committed together in MongoDB. Kafka publication happens asynchronously after commit, so the HTTP response does not wait for live delivery. The publisher retries failed sends with backoff; publication is at-least-once, so consumers should deduplicate by `eventID` or message ID. Attachments are stored with MongoDB messages, while Kafka events include attachment metadata rather than file data. The client reloads history over HTTP after reconnecting, but the current history queries always return only the newest 50 messages. Query pagination is ignored and the client does not request older pages, so reconnect recovery is incomplete when more than 50 messages were missed.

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

The gateway keeps voice-room membership in memory. It checks channel/server or DM permissions when joining, and checks that both peers are registered in the same call before relaying a signal. It does not revalidate or evict an already joined socket when membership or channel access is revoked; client-side handling of lifecycle events is not a server-side access control. Audio is not stored or relayed by the API. The current gateway assumes one Channel API instance; deployments with multiple instances need a shared Socket.IO adapter. A TURN service may be needed for peers that cannot connect directly, and the full-mesh topology is intended for small calls.

## Local deployment

`docker compose up --build` runs the five APIs, MySQL, MongoDB configured as a single-node replica set, Kafka, and Kafka UI. Migrations and Kafka topic setup are startup dependencies. API health checks call `/health`, which verifies HTTP responsiveness only and does not establish dependency readiness. The single-node database and Kafka setup is intended for local development rather than high availability. See [README.md](./README.md) for environment variables, ports, startup commands, and additional deployment notes.

## End-to-end sequence diagrams

The diagrams below show the normal handoffs. Route-level authorization gaps, post-write Kafka failure behavior, and reconnect history limits are called out rather than hidden in the happy path.

### Register and log in

```mermaid
sequenceDiagram
    actor User
    participant UI as AuthPage.jsx
    participant Client as api.js
    participant Route as Auth routes.js
    participant Service as Auth service.js
    participant SQL as MySQL via Prisma
    participant JWT as common/http.js

    User->>UI: Submit registration or login form
    UI->>Client: authApi.register(data) / authApi.login(data)
    Client->>Route: POST /auth/register or /auth/login
    Route->>Service: require fields, then register() / login()
    alt Register
        Service->>Service: Validate email and password; scrypt hash
        Service->>SQL: Transaction: create User + UserAccount
    else Login
        Service->>SQL: Find UserAccount by normalized email
        Service->>Service: scrypt verify password
    end
    SQL-->>Service: Persisted account/user or credential result
    Service->>JWT: createToken(account)
    JWT-->>Service: Signed JWT (two-hour expiry)
    Service-->>Client: user + token
    Client-->>UI: Response
    UI->>UI: AuthContext.login stores token and user
```

For later protected HTTP requests, `client/src/api.js` adds the stored token to the Authorization header; `requireAuth` in `services/common/http.js` verifies it and assigns the decoded payload to `req.auth`. The Browser's Socket.IO connection passes that token in the handshake; the Socket.IO middleware in the same file verifies it and disconnects the socket at token expiry. Whether an HTTP route actually invokes `requireAuth` is route-specific.

### Server, membership, channel, and role operations

```mermaid
sequenceDiagram
    actor Client
    participant UI as ServerRail / ChannelSidebar
    participant API as server or channel route
    participant Check as common/domain.js
    participant SQL as MySQL via Prisma
    participant Mongo as MongoDB relations
    participant Kafka as Kafka producer
    participant Relay as Channel Socket.IO consumer

    Client->>UI: Create server
    UI->>API: POST /servers (JWT)
    API->>Check: requireAuth; createServer()
    API->>SQL: Insert Server record
    API->>Mongo: Create creator membership document
    API->>Kafka: Publish server.created after writes
    Kafka-->>Relay: Lifecycle event
    Relay-->>UI: server:event in creator's user room
    API-->>Client: 201 server

    Client->>API: POST /servers/:id/members (JWT)
    API->>SQL: Confirm server and user account exist
    API->>Mongo: Add member to ServerRelations
    API-->>Client: 201 member

    Client->>API: POST /channels (JWT)
    API->>Check: requireServerCreator()
    API->>SQL: Insert Channel record
    API->>Mongo: Add channel access record to ServerRelations
    API->>Kafka: Publish channel.created after writes
    Kafka-->>Relay: Lifecycle event
    Relay-->>UI: channel:event in server room
    API-->>Client: 201 channel

    Client->>API: Create/update role (JWT expected)
    API->>SQL: Create/update Role row
    Client->>API: Assign role (JWT expected)
    API->>SQL: Find role and check server ownership
    API->>Mongo: Add role ID on member
    Client->>API: Unassign role (JWT expected)
    API->>Mongo: Remove role ID from member
    API-->>Client: Role result
```

Important details: server and channel lifecycle publication occurs after database writes, not in an outbox transaction. If a database write succeeds and Kafka publication fails, the request can fail after the persisted change. Server membership changes use MongoDB relation documents, while server/channel/role records are SQL rows. Role routes currently omit `requireAuth`; the last path describes intended authenticated use but those route handlers may fail when accessing `req.auth`. `GET /servers/:serverID` is currently public. See [Known implementation gaps](./README.md#known-implementation-gaps).

### Message send, outbox, live delivery, and history recovery

```mermaid
sequenceDiagram
    actor User
    participant UI as MessagePane.jsx
    participant Client as api.js
    participant Route as channel/routes.js
    participant Service as channel/service.js
    participant Mongo as MongoDB transaction
    participant Publisher as kafka/outbox.js
    participant Kafka as Kafka
    participant Consumer as kafka/socket-consumer.js
    participant Gateway as channel/socket.js
    participant Other as Other joined clients

    User->>UI: Send channel or DM message
    UI->>Client: channelApi.sendMessage() / sendDMMessage()
    Client->>Route: POST channel/conversation messages (JWT)
    Route->>Service: createChannelMessage() / createDirectMessage()
    Service->>Mongo: Start session transaction
    Service->>Mongo: Insert Message + OutboxEvent
    opt Direct message
        Service->>Mongo: Update conversation updatedAt
    end
    Mongo-->>Route: Commit
    Route-->>UI: 201 saved message
    Publisher->>Mongo: Claim pending event (poll)
    Publisher->>Kafka: Publish keyed event
    Kafka-->>Consumer: Consume event
    Consumer->>Gateway: relaySocketEvent(io, event)
    Gateway-->>Other: message:event to target room
    UI->>UI: Merge event by message ID
```

The key atomic boundary is MongoDB only. The message and outbox record are written in one transaction; Kafka publication is asynchronous. A simplified excerpt from `services/channel/service.js`:

```js
await session.withTransaction(async () => {
  const [createdMessage] = await Message.create([messageData], { session });
  await enqueueMessageEvent(session, "message.sent", createdMessage);
});
```

`messageData` is built separately for channel and DM messages. Edits and deletes use the same transaction/outbox pattern. Lifecycle events for servers/channels instead publish after their writes.

```mermaid
sequenceDiagram
    participant Browser as MessagePane.jsx
    participant Socket as Socket.IO client
    participant Middleware as common/http.js
    participant Handler as channel/socket.js
    participant HTTP as channel/routes.js
    participant History as channel/service.js
    participant Mongo as MongoDB

    Browser->>Socket: Connect with auth.token
    Socket->>Middleware: Verify JWT handshake
    Middleware-->>Socket: Authenticated socket
    Socket->>Handler: room:join {channel|dm, id}
    Handler->>History: Check channel access or DM membership
    History->>Mongo: Read current membership/conversation
    Mongo-->>Handler: Authorization result
    Handler-->>Browser: Join acknowledgment
    Browser->>HTTP: GET messages after join/reconnect (JWT)
    HTTP->>History: listMessages / listConversationMessages
    History->>Mongo: Query newest 50 messages
    Mongo-->>Browser: {items, total, limit, offset}
```

The client listens for Socket.IO `connect`, rejoins its selected room, and reloads history after the join acknowledgment. Current query paging is fixed at 50 newest messages: requested limit/offset are ignored, and the UI has no older-page fetch. Thus the diagram's reload is a partial recovery if more than 50 events arrived while offline. Existing sockets are also not evicted server-side when permissions change.

### Voice authorization and WebRTC signaling

```mermaid
sequenceDiagram
    actor A as Participant A browser
    participant UI as VoiceCall.jsx
    participant Socket as Authenticated Socket.IO
    participant Handler as channel/socket.js
    participant Access as channel/service.js + common/domain.js
    participant Map as In-memory voiceRooms
    actor B as Participant B browser

    A->>UI: Click Join Call
    UI->>UI: getUserMedia({audio:true})
    UI->>Socket: voice:join {type, id}
    Socket->>Handler: Validate voice channel / DM request
    Handler->>Access: Check voice type + channel access, or DM membership
    Access-->>Handler: Authorized / rejected
    Handler->>Map: Add socket and read existing participants
    Handler-->>UI: Join acknowledgment + participant list
    UI->>B: Create RTCPeerConnection and send offer
    UI->>Socket: voice:signal {to, signal}
    Socket->>Handler: Verify sender and recipient are in same call
    Handler->>B: Relay voice:signal to recipient socket
    B->>Socket: Return answer and ICE candidates
    Socket->>A: Relay signal to participant socket
    A->>B: WebRTC peer-to-peer audio
    B->>A: WebRTC peer-to-peer audio
```

Voice-room membership and signaling authorization use process memory. The API does not relay audio. Permission is checked at join, not continuously; an already joined socket is not forcibly removed when access is revoked.

### Local Docker startup

```mermaid
sequenceDiagram
    actor Developer
    participant Compose as docker-compose.yml
    participant SQL as MySQL
    participant Mongo as MongoDB
    participant RS as mongo-rs-init
    participant Kafka as Kafka broker
    participant Topics as kafka-admin
    participant Migrate as migrate service
    participant APIs as API containers

    Developer->>Compose: docker compose up --build
    Compose->>SQL: Start and wait for SQL health
    Compose->>Mongo: Start and wait for Mongo ping
    Compose->>Kafka: Start and wait for broker health
    Mongo-->>RS: Healthy dependency
    RS->>Mongo: Initiate single-node replica set
    Kafka-->>Topics: Healthy dependency
    Topics->>Kafka: Create configured topics
    SQL-->>Migrate: Healthy dependency
    Migrate->>SQL: prisma migrate deploy
    Compose->>APIs: Start when configured dependencies complete
    APIs->>Mongo: Connect where service uses Mongo
    APIs->>Kafka: Connect producer/consumer where service uses Kafka
    APIs-->>Compose: HTTP /health responds
```

Compose dependencies vary by service: all APIs depend on MySQL and the separate migrate service; Mongo-backed APIs depend on Mongo health, Channel additionally waits for replica-set initialization, and Server/Channel wait for Kafka topic setup. The Auth Dockerfile command also runs `prisma migrate deploy` after the separate migration dependency completes. API health checks only probe HTTP `/health`; they do not prove that SQL, MongoDB, or Kafka operations are healthy.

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
