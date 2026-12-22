export enum ContestStatus {
  DRAFT = 'draft',
  ACTIVE = 'active',
  CHECKING = 'checking',
  FINISHED = 'finished',
}

export enum ParticipantStatus {
  NEW = 'new',
  PENDING = 'pending',
  CONFIRMED = 'confirmed',
  CANCELLED = 'cancelled',
}

export enum BroadcastStatus {
  DRAFT = 'draft',
  PROCESSING = 'processing',
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

export enum BroadcastRecipientStatus {
  PENDING = 'pending',
  SENT = 'sent',
  FAILED = 'failed',
  BLOCKED = 'blocked',
}
