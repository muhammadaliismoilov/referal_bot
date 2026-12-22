import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { ParticipantStatus } from '../enums/database.enums';
import { ContestEntity } from './contest.entity';
import { UserEntity } from './user.entity';

@Entity({ name: 'participants' })
@Check('chk_participants_no_self_referral', 'referrer_id <> user_id')
@Index('idx_participants_contest_referrer_status', ['contestId', 'referrerId', 'status'])
@Index('idx_participants_contest_status_confirm', ['contestId', 'status', 'confirmAfter'])
@Index('idx_participants_user_id', ['userId'])
export class ParticipantEntity {
  @PrimaryColumn({ name: 'contest_id', type: 'int' })
  contestId!: number;

  @PrimaryColumn({ name: 'user_id', type: 'bigint' })
  userId!: string;

  @Column({ name: 'referrer_id', type: 'bigint', nullable: true })
  referrerId!: string | null;

  @Column({
    type: 'enum',
    enum: ParticipantStatus,
    enumName: 'participant_status_enum',
    default: ParticipantStatus.NEW,
  })
  status!: ParticipantStatus;

  @Column({ name: 'captcha_passed', type: 'boolean', default: false })
  captchaPassed!: boolean;

  @Column({ name: 'was_member_before', type: 'boolean', default: false })
  wasMemberBefore!: boolean;

  @Column({ name: 'is_banned', type: 'boolean', default: false })
  isBanned!: boolean;

  @Column({ name: 'confirm_after', type: 'timestamptz', nullable: true })
  confirmAfter!: Date | null;

  @Column({ name: 'confirmed_at', type: 'timestamptz', nullable: true })
  confirmedAt!: Date | null;

  @ManyToOne(() => ContestEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contest_id' })
  contest!: ContestEntity;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: UserEntity;
}
