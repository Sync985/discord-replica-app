export const messageSentTopic = "message-sent";

export const messageTopics = [
    {
        topic: messageSentTopic
    },
    {
        topic: "message-edit"
    },
    {
        topic: "message-delete"
    },
    {
        topic: "list-message"
    }
]
export const notificationTopics = [
    {
        topic: "notification-status"
    },
    {
        topic: "notification-message-server"
    },
    {
        topic: "notification-message-inbox"
    },
    {
        topic: "notification-message-typing"
    }
]
export const channelTopics = [
    {
        topic: "channel-add-member"
    },
    {
        topic: "channel-delete-member"
    },
    {
        topic: "add-channel"
    },
    {
        topic: "delete-channel"
    },
]
export const serverTopics = [
    {
        topic: "member-nickname-change"
    },
    {
        topic: "server-add-member"
    },
    {
        topic: "server-delete-member"
    },
    {
        topic: "add-server"
    },
    {
        topic: "delete-server"
    },
]
export const roleTopics = [
    {
        topic: "add-role"
    },
    {
        topic: "edit-role"
    },
    {
        topic: "delete-role"
    }
]