import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity({ name: 'channels' })
export class ChannelEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'chat_id', type: 'bigint', unique: true })
  chatId!: string;

  @Column({ type: 'varchar', length: 255 })
  title!: string;

  @Column({ name: 'invite_link', type: 'varchar', length: 512 })
  inviteLink!: string;

  @Index('idx_channels_is_active')
  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;
}
