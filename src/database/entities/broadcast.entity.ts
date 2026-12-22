import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { BroadcastStatus } from '../enums/database.enums';

@Entity({ name: 'broadcasts' })
@Index('idx_broadcasts_status', ['status'])
export class BroadcastEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'admin_id', type: 'bigint' })
  adminId!: string;

  @Column({ name: 'from_chat_id', type: 'bigint' })
  fromChatId!: string;

  @Column({ name: 'message_id', type: 'bigint' })
  messageId!: string;

  @Column({
    type: 'enum',
    enum: BroadcastStatus,
    enumName: 'broadcast_status_enum',
    default: BroadcastStatus.DRAFT,
  })
  status!: BroadcastStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
