import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { ContestStatus } from '../enums/database.enums';

export interface ContestPrize {
  place: number;
  reward: string;
  minReferrals: number;
}

@Entity({ name: 'contests' })
@Index('uq_contests_single_active', ['status'], {
  unique: true,
  where: `"status" = 'active'`,
})
export class ContestEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({
    type: 'enum',
    enum: ContestStatus,
    enumName: 'contest_status_enum',
    default: ContestStatus.DRAFT,
  })
  status!: ContestStatus;

  @Column({ name: 'starts_at', type: 'timestamptz' })
  startsAt!: Date;

  @Column({ name: 'ends_at', type: 'timestamptz' })
  endsAt!: Date;

  @Column({ name: 'min_for_money', type: 'int', default: 0 })
  minForMoney!: number;

  @Column({ name: 'min_for_book', type: 'int', default: 0 })
  minForBook!: number;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  prizes!: ContestPrize[];
}
