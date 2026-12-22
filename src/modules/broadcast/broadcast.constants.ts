export const BROADCAST_QUEUE = 'broadcast';

export interface BroadcastJobData {
  broadcastId: number;
  userId: string;
  fromChatId: string;
  messageId: number;
}
