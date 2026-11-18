# fullstack-final

For the implemented stack, file ownership map, and end-to-end request/message/voice/deployment diagrams, see [architecture.md](./architecture.md).

## API services

The API runs as five independent Express services. Configure `JWT_SECRET` and the SQL and MongoDB connection variables in the repository-root `.env` before starting them. A high-entropy secret of at least 32 characters is recommended, but the application does not currently validate the minimum length at startup. Services load that root `.env` file regardless of the current working directory, so you can also run `node index.js` from an individual service directory.

Run all services with `npm start`, or start one with `npm run start:auth`, `npm run start:user`, `npm run start:server`, `npm run start:channel`, or `npm run start:role`. When running outside Docker, apply pending SQL migrations first with `npm run migrate`. `docker compose up --build` waits for both databases, applies migrations, and then starts the APIs.

| Service | Default port | Main endpoints |
| --- | ---: | --- |
| Auth | 3000 | `POST /auth/register`, `POST /auth/login`, `GET /auth/me` |
| User | 3001 | `GET /users`, `GET /users/:email`, `PATCH /users/:email`, `DELETE /users/:email`, `/friends` CRUD and `/friends/requests` |
| Server | 3002 | `/servers` CRUD and server member join/list/leave |
| Channel | 3003 | `/channels` CRUD, channel access, channel messages, direct-message conversations, and `/friends` gateway |
| Role | 3004 | `/roles` CRUD and server member role assignment |

JWT-protected routes require an Authorization: Bearer <token> header, but route protection is incomplete as described under Known implementation gaps. Tokens issued by the Auth API currently expire after two hours. Core entities are stored in MySQL; server membership, channel access, role assignments, conversations, and messages use MongoDB.



Each API exposes `GET /health`. It reports that the HTTP process responds, but does not check database or Kafka connectivity. Docker Compose uses this endpoint for API health checks; `docker compose ps` therefore does not guarantee that downstream dependencies remain available. MongoDB runs as a single-node replica set in Compose because direct-message writes use MongoDB transactions.

### Known implementation gaps

These are current behaviors, not intended access policies:

| Area | Current behavior and impact |
| --- | --- |
| User API | `GET /users` and `GET /users/:email` do not require a JWT and return profile fields including phone number and country. The user router also omits authentication middleware for profile updates/deletes; those handlers access `req.auth` and fail before enforcing ownership. |
| Server details | `GET /servers/:serverID` does not require authentication or membership and returns the server record together with its channels and roles. |
| Role API and channel access list | Role routes and `GET /channels/:channelID/authorized-members` omit authentication middleware, then access `req.auth`; these requests can fail with a server error rather than enforce the intended creator/member policy. |
| Socket.IO authorization | Channel, server, and DM room permissions are checked when a socket joins. Existing sockets are not server-side evicted when membership or channel access is revoked, so an already-joined client can continue receiving room events or participating in voice until it leaves or disconnects. Client-side reactions to lifecycle events are not an authorization control. |
| Channel/DM history | History endpoints always return the newest 50 messages. Request pagination values are ignored, and the client has no older-history paging, so reconnect recovery does not retrieve every missed message in a busy conversation. |
| Server membership cleanup | Leaving or being removed from a server removes the member record but does not remove that email from restricted-channel allowlists. Rejoining can restore access based on an old grant. |

## Kafka outbox and Socket.IO delivery

The Channel API stores each channel/direct message create, edit, or delete and its `message-sent` outbox event in the same MongoDB transaction. An outbox publisher sends committed events to Kafka asynchronously and retries failures with backoff. A Kafka consumer forwards those events through Socket.IO to connected clients in the matching channel or direct-message room. Socket connections require a valid JWT. Room joins are checked against channel access, server membership, or conversation membership when the client joins; later permission changes do not currently evict existing sockets. Message GET requests continue to read from MongoDB, the source of truth.

The client continues to create messages over HTTP and uses Socket.IO for live updates. On reconnect it rejoins its selected room and reloads the newest 50 messages over HTTP; older history cannot currently be paged, so this does not recover every missed message when more than 50 arrive offline. Kafka publication is at-least-once, so event consumers and clients should use `eventID`/message ID for deduplication. Set `CLIENT_ORIGIN` (or comma-separated `CLIENT_ORIGINS`) to configure Socket.IO origins outside local development. The HTTP API currently uses permissive Express CORS middleware. The client connects to `http://localhost:3003` by default; set `VITE_CHANNEL_API_URL` in the client environment when the Channel API has another browser-reachable URL.

Socket.IO also tracks ephemeral user presence and typing activity. Online presence is held in the Channel API process while at least one authenticated socket is connected; it is not persisted and is shared with users who share a server or DM. Typing signals are sent only to an authorized channel or conversation room and expire after inactivity.

### Voice chat

Server channels support `text` and `voice` types. New channel creation and updates reject `announcement`; existing announcement records remain usable and are displayed as text channels. Selecting a voice channel opens its call panel. In a DM, use the **Voice call** control in the conversation header. Users must explicitly join the call, and can mute/unmute or leave at any time. The panel lists the call's participants. Calls are not recorded or stored by the API.

Voice-channel joins check current server membership and channel access; DM joins check conversation membership. WebRTC offer/answer and ICE signaling is relayed only between participants registered in the same in-memory call. These authorization checks happen on join; the server does not currently remove a participant when their membership or channel access is revoked. Audio and optional camera video flow peer-to-peer in a full mesh, so each participant connects directly to every other participant. Join with **Join with Video** to enable the camera immediately, or turn the camera on/off from the in-call controls. Camera and microphone access require browser permission and a secure context (HTTPS, or localhost). The browser uses a public STUN server by default. Set `VITE_WEBRTC_ICE_SERVERS` to a JSON array of WebRTC `iceServers` objects to configure STUN/TURN; this value is exposed to browsers, so use short-lived TURN credentials. Networks that block direct connections require TURN, and larger calls should use an SFU.

Voice participant state is held in Channel API memory, not persisted. A disconnected client is removed from the call; a client with an active microphone attempts to rejoin after the Socket.IO connection recovers. The current client leaves on receipt of certain member/server/channel lifecycle events, but the server does not enforce that cleanup for a connected client that ignores those events. As with other Socket.IO events, voice rooms currently assume a single Channel API instance; add a shared Socket.IO adapter before scaling the service horizontally.

The chat composer supports selecting multiple files. Images are previewed and optimized to WebP at up to 1920 pixels per side and 82% quality when that reduces their size. Messages support up to 10 attachments and 8 MB total after optimization; individual source files are limited to 25 MB. Attachments are stored with their MongoDB message, while Kafka events carry attachment metadata only.

Server create/delete/member-leave and channel create/delete events use the existing server/channel Kafka topics. The Server and Channel APIs publish lifecycle events after their database operations succeed; the Channel API's Kafka consumer relays them to authenticated user or server rooms. These lifecycle events are not written to the MongoDB outbox, so a Kafka publishing failure is reported by the API rather than transactionally retried. The Channel API validates server-room joins against current membership.

The Socket.IO gateway currently assumes a single Channel API instance. Add a shared Socket.IO adapter (for example, Redis) before running multiple instances so broadcasts reach clients connected to every instance.

Docker Compose initializes a single-node MongoDB replica set and creates Kafka topics before starting the Channel API. When running the API outside Compose, configure `MONGO_URI` and `MONGO_REPLICA_SET` for a replica set whose advertised address is reachable by the API. The single-node MongoDB and Kafka configurations are for local development, not high availability.

### Direct-message event flow

```text
Client             Channel API             MongoDB                  Outbox publisher       Kafka
  |                     |                      |                            |                 |
  | POST direct message |                      |                            |                 |
  |-------------------->|                      |                            |                 |
  |                     | begin transaction    |                            |                 |
  |                     |--------------------->|                            |                 |
  |                     | save message         |                            |                 |
  |                     | save pending event   |                            |                 |
  |                     | update conversation  |                            |                 |
  |                     | commit transaction   |                            |                 |
  |                     |<-------------------->|                            |                 |
  | 201 + saved message |                      |                            |                 |
  |<--------------------|                      |                            |                 |
  |                     |                      | publisher claims event     |                 |
  |                     |                      |<---------------------------|                 |
  |                     |                      |                            | publish event   |
  |                     |                      |                            |---------------->|
  |                     |                      | mark event delivered       |                 |
  |                     |                      |<---------------------------|                 |
```

The MongoDB transaction contains only MongoDB operations; it cannot commit or roll back Kafka. If the transaction aborts, the message, outbox event, and conversation update are all rolled back, so there is no event for the publisher to send. Once MongoDB commits, the API can return without waiting for Kafka. If Kafka is unavailable, the outbox event remains pending and is retried with backoff. If Kafka accepts an event but the publisher crashes before marking it delivered, a retry may publish it again. This is at-least-once delivery, so downstream consumers should deduplicate using `eventID`.

The client never connects directly to Kafka: the Channel API records message changes and outbox events, then the backend consumer relays Kafka events to Socket.IO rooms. Socket.IO is a live-delivery path, not message storage; clients should continue to use the HTTP history endpoints after connecting or reconnecting. Those endpoints currently expose only the newest 50 messages, with no working pagination for older history.

`docker compose up --build` starts the APIs, Kafka, and Kafka UI. Kafka UI is available at `http://localhost:8080`. The `npm run start:kafka` script currently runs `services/kafka/index.js`, which only exports broker normalization; the sample producer/consumer implementation in that file is commented out, so this command does not currently start a standalone Kafka demo.

## Getting started

To make it easy for you to get started with GitLab, here's a list of recommended next steps.

Already a pro? Just edit this README.md and make it your own. Want to make it easy? [Use the template at the bottom](#editing-this-readme)!

## Add your files

- [ ] [Create](https://docs.gitlab.com/ee/user/project/repository/web_editor.html#create-a-file) or [upload](https://docs.gitlab.com/ee/user/project/repository/web_editor.html#upload-a-file) files
- [ ] [Add files using the command line](https://docs.gitlab.com/ee/gitlab-basics/add-file.html#add-a-file-using-the-command-line) or push an existing Git repository with the following command:

```
cd existing_repo
git remote add origin https://gitlab.duthu.net/523h0105/fullstack-final.git
git branch -M main
git push -uf origin main
```

## Integrate with your tools

- [ ] [Set up project integrations](https://gitlab.duthu.net/523h0105/fullstack-final/-/settings/integrations)

## Collaborate with your team

- [ ] [Invite team members and collaborators](https://docs.gitlab.com/ee/user/project/members/)
- [ ] [Create a new merge request](https://docs.gitlab.com/ee/user/project/merge_requests/creating_merge_requests.html)
- [ ] [Automatically close issues from merge requests](https://docs.gitlab.com/ee/user/project/issues/managing_issues.html#closing-issues-automatically)
- [ ] [Enable merge request approvals](https://docs.gitlab.com/ee/user/project/merge_requests/approvals/)
- [ ] [Automatically merge when pipeline succeeds](https://docs.gitlab.com/ee/user/project/merge_requests/merge_when_pipeline_succeeds.html)

## Test and Deploy

Use the built-in continuous integration in GitLab.

- [ ] [Get started with GitLab CI/CD](https://docs.gitlab.com/ee/ci/quick_start/index.html)
- [ ] [Analyze your code for known vulnerabilities with Static Application Security Testing(SAST)](https://docs.gitlab.com/ee/user/application_security/sast/)
- [ ] [Deploy to Kubernetes, Amazon EC2, or Amazon ECS using Auto Deploy](https://docs.gitlab.com/ee/topics/autodevops/requirements.html)
- [ ] [Use pull-based deployments for improved Kubernetes management](https://docs.gitlab.com/ee/user/clusters/agent/)
- [ ] [Set up protected environments](https://docs.gitlab.com/ee/ci/environments/protected_environments.html)

***

# Editing this README

When you're ready to make this README your own, just edit this file and use the handy template below (or feel free to structure it however you want - this is just a starting point!). Thank you to [makeareadme.com](https://www.makeareadme.com/) for this template.

## Suggestions for a good README
Every project is different, so consider which of these sections apply to yours. The sections used in the template are suggestions for most open source projects. Also keep in mind that while a README can be too long and detailed, too long is better than too short. If you think your README is too long, consider utilizing another form of documentation rather than cutting out information.

## Name
Choose a self-explaining name for your project.

## Description
Let people know what your project can do specifically. Provide context and add a link to any reference visitors might be unfamiliar with. A list of Features or a Background subsection can also be added here. If there are alternatives to your project, this is a good place to list differentiating factors.

## Badges
On some READMEs, you may see small images that convey metadata, such as whether or not all the tests are passing for the project. You can use Shields to add some to your README. Many services also have instructions for adding a badge.

## Visuals
Depending on what you are making, it can be a good idea to include screenshots or even a video (you'll frequently see GIFs rather than actual videos). Tools like ttygif can help, but check out Asciinema for a more sophisticated method.

## Installation
Within a particular ecosystem, there may be a common way of installing things, such as using Yarn, NuGet, or Homebrew. However, consider the possibility that whoever is reading your README is a novice and would like more guidance. Listing specific steps helps remove ambiguity and gets people to using your project as quickly as possible. If it only runs in a specific context like a particular programming language version or operating system or has dependencies that have to be installed manually, also add a Requirements subsection.

## Usage
Use examples liberally, and show the expected output if you can. It's helpful to have inline the smallest example of usage that you can demonstrate, while providing links to more sophisticated examples if they are too long to reasonably include in the README.

## Support
Tell people where they can go to for help. It can be any combination of an issue tracker, a chat room, an email address, etc.

## Roadmap
If you have ideas for releases in the future, it is a good idea to list them in the README.

## Contributing
State if you are open to contributions and what your requirements are for accepting them.

For people who want to make changes to your project, it's helpful to have some documentation on how to get started. Perhaps there is a script that they should run or some environment variables that they need to set. Make these steps explicit. These instructions could also be useful to your future self.

You can also document commands to lint the code or run tests. These steps help to ensure high code quality and reduce the likelihood that the changes inadvertently break something. Having instructions for running tests is especially helpful if it requires external setup, such as starting a Selenium server for testing in a browser.

## Authors and acknowledgment
Show your appreciation to those who have contributed to the project.

## License
For open source projects, say how it is licensed.

## Project status
If you have run out of energy or time for your project, put a note at the top of the README saying that development has slowed down or stopped completely. Someone may choose to fork your project or volunteer to step in as a maintainer or owner, allowing your project to keep going. You can also make an explicit request for maintainers.
