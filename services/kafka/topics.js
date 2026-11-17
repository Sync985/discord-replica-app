export const messageSentTopic = "message-sent";
export const addServerTopic = "add-server";
export const deleteServerTopic = "delete-server";
export const serverDeleteMemberTopic = "server-delete-member";
export const addChannelTopic = "add-channel";
export const deleteChannelTopic = "delete-channel";
export const memberNicknameChangeTopic = "member-nickname-change";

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
        topic: addChannelTopic
    },
    {
        topic: deleteChannelTopic
    },
]
export const serverTopics = [
    {
        topic: memberNicknameChangeTopic
    },
    {
        topic: "server-add-member"
    },
    {
        topic: "server-delete-member"
    },
    {
        topic: addServerTopic
    },
    {
        topic: deleteServerTopic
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