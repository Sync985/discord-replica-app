// API base URLs matching each microservice port
const BASES = {
  auth:    'http://localhost:3000',
  user:    'http://localhost:3001',
  server:  'http://localhost:3002',
  channel: 'http://localhost:3003',
  role:    'http://localhost:3004',
}

function getToken() {
  return localStorage.getItem('token')
}

async function request(service, method, path, body) {
  const token = getToken()
  const headers = { 'Content-Type': 'application/json' }
  if (token) headers['Authorization'] = `Bearer ${token}`

  const res = await fetch(`${BASES[service]}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }))
    throw Object.assign(new Error(err.error || 'Request failed'), { status: res.status })
  }

  return res.status === 204 ? null : res.json()
}

// Auth
export const authApi = {
  register: (data)  => request('auth', 'POST', '/auth/register', data),
  login:    (data)  => request('auth', 'POST', '/auth/login', data),
  me:       ()      => request('auth', 'GET',  '/auth/me'),
}

// User
export const userApi = {
  list:   ()             => request('user', 'GET',    '/users'),
  get:    (email)        => request('user', 'GET',    `/users/${encodeURIComponent(email)}`),
  getProfile: (email)    => request('user', 'GET',    `/users/${encodeURIComponent(email)}/profile`),
  update: (email, data)  => request('user', 'PATCH',  `/users/${encodeURIComponent(email)}`, data),
  delete: (email)        => request('user', 'DELETE', `/users/${encodeURIComponent(email)}`),
  // Friends
  listFriends:       ()             => request('user', 'GET',    '/friends'),
  sendFriendRequest: (email)        => request('user', 'POST',   '/friends/requests', { email }),
  acceptFriendRequest: (requestID)  => request('user', 'POST',   `/friends/requests/${requestID}/accept`),
  rejectFriendRequest: (requestID)  => request('user', 'POST',   `/friends/requests/${requestID}/reject`),
  removeFriend:      (email)        => request('user', 'DELETE', `/friends/${encodeURIComponent(email)}`),
}

// Server
export const serverApi = {
  list:          ()               => request('server', 'GET',    '/servers'),
  search:        (name)           => request('server', 'GET',    `/servers/search?${new URLSearchParams({ name })}`),
  get:           (id)             => request('server', 'GET',    `/servers/${id}`),
  create:        (data)           => request('server', 'POST',   '/servers', data),
  update:        (id, data)       => request('server', 'PATCH',  `/servers/${id}`, data),
  delete:        (id)             => request('server', 'DELETE', `/servers/${id}`),
  listMembers:   (id)             => request('server', 'GET',    `/servers/${id}/members`),
  getMember:     (id, email)      => request('server', 'GET',    `/servers/${id}/members/${encodeURIComponent(email)}`),
  updateMemberNickname: (id, email, nickName) => request('server', 'PATCH', `/servers/${id}/members/${encodeURIComponent(email)}/nickname`, { nickName }),
  join:          (id)       => request('server', 'POST',   `/servers/${id}/members`),
  leave:         (id)             => request('server', 'DELETE', `/servers/${id}/members/me`),
  kickMember:    (id, email)      => request('server', 'DELETE', `/servers/${id}/members/${encodeURIComponent(email)}`),
}

// Channel
export const channelApi = {
  listForServer:  (serverID)              => request('channel', 'GET',    `/servers/${serverID}/channels`),
  get:            (channelID)             => request('channel', 'GET',    `/channels/${channelID}`),
  create:         (data)                  => request('channel', 'POST',   '/channels', data),
  update:         (channelID, data)       => request('channel', 'PATCH',  `/channels/${channelID}`, data),
  delete:         (channelID)             => request('channel', 'DELETE', `/channels/${channelID}`),
  listMessages:   (channelID)      => request('channel', 'GET',    `/channels/${channelID}/messages`), //! query
  sendMessage:    (channelID, content, attachments = [])    => request('channel', 'POST',   `/channels/${channelID}/messages`, { content, attachments }),
  editMessage:    (messageID, content)    => request('channel', 'PATCH',  `/messages/${messageID}`, { content }),
  deleteMessage:  (messageID)             => request('channel', 'DELETE', `/messages/${messageID}`),
  // DMs
  listConversations: ()                           => request('channel', 'GET',  '/conversations'),
  createConversation: (participantEmails)         => request('channel', 'POST', '/conversations', { participantEmails }),
  deleteConversation: (convID)                    => request('channel', 'DELETE', `/conversations/${convID}`),
  listDMMessages: (convID)                 => request('channel', 'GET',  `/conversations/${convID}/messages`), //!query
  sendDMMessage:  (convID, content, attachments = []) => request('channel', 'POST', `/conversations/${convID}/messages`, { content, attachments }),
  // Channel access
  grantAccess: (channelID, email)  => request('channel', 'PUT',    `/channels/${channelID}/authorized-members/${encodeURIComponent(email)}`),
  revokeAccess:(channelID, email)  => request('channel', 'DELETE', `/channels/${channelID}/authorized-members/${encodeURIComponent(email)}`),
  listAuthorized:(channelID)       => request('channel', 'GET',    `/channels/${channelID}/authorized-members`),
}

// Friend
export const friendApi = {
  list:          ()             => request('user', 'GET',    '/friends').catch(() => request('channel', 'GET', '/friends')),
  sendRequest:   (email)        => request('user', 'POST',   '/friends/requests', { email }).catch(() => request('channel', 'POST', '/friends/requests', { email })),
  acceptRequest: (requestID)    => request('user', 'POST',   `/friends/requests/${requestID}/accept`).catch(() => request('channel', 'POST', `/friends/requests/${requestID}/accept`)),
  rejectRequest: (requestID)    => request('user', 'POST',   `/friends/requests/${requestID}/reject`).catch(() => request('channel', 'POST', `/friends/requests/${requestID}/reject`)),
  removeFriend:  (email)        => request('user', 'DELETE', `/friends/${encodeURIComponent(email)}`).catch(() => request('channel', 'DELETE', `/friends/${encodeURIComponent(email)}`)),
}

// Role
export const roleApi = {
  listForServer:  (serverID)              => request('role', 'GET',    `/servers/${serverID}/roles`),
  get:            (roleID)                => request('role', 'GET',    `/roles/${roleID}`),
  create:         (data)                  => request('role', 'POST',   '/roles', data),
  update:         (roleID, data)          => request('role', 'PATCH',  `/roles/${roleID}`, data),
  delete:         (roleID)                => request('role', 'DELETE', `/roles/${roleID}`),
  assignRole:     (serverID, email, roleID) => request('role', 'PUT',    `/servers/${serverID}/members/${encodeURIComponent(email)}/roles/${roleID}`),
  unassignRole:   (serverID, email, roleID) => request('role', 'DELETE', `/servers/${serverID}/members/${encodeURIComponent(email)}/roles/${roleID}`),
}

// function toQuery(obj) {
//   if (!obj) return ''
//   const query = Object.fromEntries(
//     Object.entries(obj).filter(([, value]) => value !== null && value !== undefined),
//   )
//   const params = new URLSearchParams(query).toString()
//   return params ? `?${params}` : ''
// }
