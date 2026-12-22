import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { BroadcastRecipientStatus } from '../enums/database.enums';
import { BroadcastEntity } from './broadcast.entity';
import { UserEntity } from './user.entity';

@Entity({ name: 'broadcast_recipients' })
@Index('idx_broadcast_recipients_broadcast_status', ['broadcastId', 'status'])
export class BroadcastRecipientEntity {
  @PrimaryColumn({ name: 'broadcast_id', type: 'int' })
  broadcastId!: number;

  @PrimaryColumn({ name: 'user_id', type: 'bigint' })
  userId!: string;

  @Column({
    type: 'enum',
    enum: BroadcastRecipientStatus,
    enumName: 'broadcast_recipient_status_enum',
    default: BroadcastRecipientStatus.PENDING,
  })
  status!: BroadcastRecipientStatus;

  @ManyToOne(() => BroadcastEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'broadcast_id' })
  broadcast!: BroadcastEntity;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: UserEntity;
}
