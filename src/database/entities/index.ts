import { AdminEntity } from './admin.entity';
import { BroadcastRecipientEntity } from './broadcast-recipient.entity';
import { BroadcastEntity } from './broadcast.entity';
import { ChannelEntity } from './channel.entity';
import { ContestEntity } from './contest.entity';
import { ParticipantEntity } from './participant.entity';
import { UserEntity } from './user.entity';

export {
  AdminEntity,
  BroadcastEntity,
  BroadcastRecipientEntity,
  ChannelEntity,
  ContestEntity,
  ParticipantEntity,
  UserEntity,
};

export const ALL_ENTITIES = [
  UserEntity,
  AdminEntity,
  ChannelEntity,
  ContestEntity,
  ParticipantEntity,
  BroadcastEntity,
  BroadcastRecipientEntity,
];
