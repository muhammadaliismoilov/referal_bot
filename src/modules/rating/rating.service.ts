import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { ParticipantEntity } from '../../database/entities';
import { ParticipantStatus } from '../../database/enums/database.enums';

export interface RatingEntry {
  userId: string;
  maskedName: string;
  score: number;
  rank: number;
}

export interface RatingResult {
  top30: RatingEntry[];
  myRank: RatingEntry | null;
}

export interface UserReferralStats {
  confirmed: number;
  pending: number;
  cancelled: number;
}

export function maskName(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) {
    return '***';
  }
  const chars = Array.from(trimmed);
  if (chars.length === 1) {
    return `${chars[0]}***`;
  }
  return `${chars[0]}***${chars[chars.length - 1]}`;
}

@Injectable()
export class RatingService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(ParticipantEntity)
    private readonly participantRepo: Repository<ParticipantEntity>,
  ) {}

  async getUserStats(
    contestId: number,
    userId: string,
  ): Promise<UserReferralStats> {
    const rows: Array<{ status: ParticipantStatus; cnt: string }> =
      await this.participantRepo
        .createQueryBuilder('p')
        .select('p.status', 'status')
        .addSelect('COUNT(*)', 'cnt')
        .where('p.contest_id = :contestId', { contestId })
        .andWhere('p.referrer_id = :userId', { userId })
        .andWhere('p.was_member_before = false')
        .andWhere('p.is_banned = false')
        .andWhere('p.status IN (:...statuses)', {
          statuses: [
            ParticipantStatus.CONFIRMED,
            ParticipantStatus.PENDING,
            ParticipantStatus.CANCELLED,
          ],
        })
        .groupBy('p.status')
        .getRawMany();

    const stats: UserReferralStats = {
      confirmed: 0,
      pending: 0,
      cancelled: 0,
    };

    for (const row of rows) {
      const count = Number(row.cnt);
      if (row.status === ParticipantStatus.CONFIRMED) stats.confirmed = count;
      if (row.status === ParticipantStatus.PENDING) stats.pending = count;
      if (row.status === ParticipantStatus.CANCELLED) stats.cancelled = count;
    }

    return stats;
  }

  async getContestRating(
    contestId: number,
    currentUserId: string,
  ): Promise<RatingResult> {
    const rawRows: Array<{
      user_id: string;
      full_name: string;
      score: number;
      rank: number;
    }> = await this.dataSource.query(
      `
      WITH scores AS (
        SELECT
          p.referrer_id AS user_id,
          COUNT(*)::int AS score,
          MAX(p.confirmed_at) AS last_confirmed_at
        FROM participants p
        INNER JOIN participants ref_p
          ON ref_p.contest_id = p.contest_id
         AND ref_p.user_id = p.referrer_id
         AND ref_p.is_banned = false
        WHERE p.contest_id = $1
          AND p.status = 'confirmed'
          AND p.was_member_before = false
          AND p.is_banned = false
          AND p.referrer_id IS NOT NULL
        GROUP BY p.referrer_id
      ),
      ranked AS (
        SELECT
          s.user_id,
          u.full_name,
          s.score,
          ROW_NUMBER() OVER (ORDER BY s.score DESC, s.last_confirmed_at ASC)::int AS rank
        FROM scores s
        INNER JOIN users u ON u.id = s.user_id
      )
      SELECT user_id, full_name, score, rank
      FROM ranked
      WHERE rank <= 30 OR user_id = $2
      ORDER BY rank ASC
      `,
      [contestId, currentUserId],
    );

    const top30: RatingEntry[] = [];
    let myRank: RatingEntry | null = null;

    for (const row of rawRows) {
      const entry: RatingEntry = {
        userId: String(row.user_id),
        maskedName: maskName(row.full_name),
        score: Number(row.score),
        rank: Number(row.rank),
      };

      if (entry.rank <= 30) {
        top30.push(entry);
      }
      if (entry.userId === currentUserId) {
        myRank = entry;
      }
    }

    return { top30, myRank };
  }
}
