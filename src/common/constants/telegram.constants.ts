import { Update } from 'grammy/types';

export const ALLOWED_UPDATES: ReadonlyArray<Exclude<keyof Update, 'update_id'>> = [
  'message',
  'callback_query',
  'chat_member',
  'my_chat_member',
];
