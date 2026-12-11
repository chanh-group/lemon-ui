/** Query key factory — mọi key tập trung, cấm string lẻ trong features. */
export const queryKeys = {
  me: ['me'] as const,
  stories: ['stories'] as const,
  friendRequests: ['friend-requests'] as const,
  userByUsername: (username: string) => ['user', 'username', username] as const,
  userByEmail: (email: string) => ['user', 'email', email] as const,
  chat: {
    relationships: ['chat', 'relationship'] as const,
    relationship: (actorId: string, peerId: string) =>
      ['chat', 'relationship', actorId, peerId] as const,
    blockedUsersRoot: ['chat', 'blocked-users'] as const,
    blockedUsers: (actorId: string) => ['chat', 'blocked-users', actorId] as const,
    conversationRoot: ['chat', 'conversation'] as const,
    userSearchRoot: ['chat', 'user-search'] as const,
    messagesRoot: ['chat', 'messages'] as const,
    conversations: ['chat', 'conversations'] as const,
    conversation: (conversationId: string) => ['chat', 'conversation', conversationId] as const,
    messages: (conversationId: string) => ['chat', 'messages', conversationId] as const,
    mediaArchive: (conversationId: string) => ['chat', 'media-archive', conversationId] as const,
    liveMessages: (conversationId: string) => ['chat', 'live-messages', conversationId] as const,
    stories: ['chat', 'stories'] as const,
    storyStorage: ['chat', 'stories', 'storage'] as const,
    friendRequests: ['chat', 'friend-requests'] as const,
    friends: ['chat', 'friends'] as const,
    groupMembers: (conversationId: string) => ['chat', 'group-members', conversationId] as const,
    replyTarget: (conversationId: string, messageId: string) =>
      ['chat', 'reply-target', conversationId, messageId] as const,
    storyReply: (storyId: string) => ['chat', 'story-reply', storyId] as const,
    userSearch: (field: 'username' | 'email', query: string) =>
      ['chat', 'user-search', field, query] as const,
  },
  calls: {
    history: ['calls', 'history'] as const,
    conversation: (conversationId: string) => ['calls', 'conversation', conversationId] as const,
    active: ['calls', 'active'] as const,
  },
}
