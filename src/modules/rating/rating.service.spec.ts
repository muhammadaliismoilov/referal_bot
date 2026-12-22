import { DataSource, Repository } from 'typeorm';
import { ParticipantEntity } from '../../database/entities';
import { maskName, RatingService } from './rating.service';

describe('RatingService', () => {
  let service: RatingService;
  let dataSourceMock: { query: jest.Mock };
  let participantRepoMock: jest.Mocked<Repository<ParticipantEntity>>;

  beforeEach(() => {
    dataSourceMock = { query: jest.fn() };
    participantRepoMock = {} as jest.Mocked<Repository<ParticipantEntity>>;
    service = new RatingService(
      dataSourceMock as unknown as DataSource,
      participantRepoMock,
    );
  });

  describe('maskName', () => {
    it('should mask normal names as First***Last', () => {
      expect(maskName('Ali')).toBe('A***i');
      expect(maskName('Sardorbek')).toBe('S***k');
    });

    it('should handle single-char and empty names safely', () => {
      expect(maskName('A')).toBe('A***');
      expect(maskName('   ')).toBe('***');
    });
  });

  describe('getContestRating', () => {
    it('should query using ROW_NUMBER() in a single SQL query and return top30 + myRank', async () => {
      dataSourceMock.query.mockResolvedValue([
        { user_id: '1', full_name: 'Ali Valiyev', score: 25, rank: 1 },
        { user_id: '2', full_name: 'Dilshod', score: 25, rank: 2 },
        { user_id: '999', full_name: 'Karim', score: 2, rank: 35 },
      ]);

      const res = await service.getContestRating(1, '999');

      expect(dataSourceMock.query).toHaveBeenCalledTimes(1);
      const sql: string = dataSourceMock.query.mock.calls[0][0];
      expect(sql).toContain('ROW_NUMBER()');
      expect(sql).toContain('ORDER BY s.score DESC, s.last_confirmed_at ASC');
      expect(sql).toContain('is_banned = false');

      expect(res.top30).toEqual([
        { userId: '1', maskedName: 'A***v', score: 25, rank: 1 },
        { userId: '2', maskedName: 'D***d', score: 25, rank: 2 },
      ]);
      expect(res.myRank).toEqual({
        userId: '999',
        maskedName: 'K***m',
        score: 2,
        rank: 35,
      });
    });

    it('should return myRank = null when user has 0 score', async () => {
      dataSourceMock.query.mockResolvedValue([
        { user_id: '1', full_name: 'Ali', score: 5, rank: 1 },
      ]);

      const res = await service.getContestRating(1, '777');
      expect(res.top30).toHaveLength(1);
      expect(res.myRank).toBeNull();
    });
  });
});
