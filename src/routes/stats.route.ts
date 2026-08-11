// src/routes/stats.route.ts
import { Elysia, t } from 'elysia'
import { authed, ok, dateQuery } from '@/routes/common'
import { toTodayStatsDto, toServiceRankDto } from '@/routes/dto'
import { todayStats, serviceRanking } from '@/services/stats.service'

export const statsRoute = new Elysia({ prefix: '/api/stats' })
  .use(authed)
  .get('/today', ({ db }) => ok(toTodayStatsDto(todayStats(db))))
  .get(
    '/services',
    ({ db, query }) =>
      ok(
        serviceRanking(db, {
          dateFrom: query.dateFrom,
          dateTo: query.dateTo,
          limit: query.limit,
        }).map(toServiceRankDto)
      ),
    { query: t.Object({ ...dateQuery, limit: t.Optional(t.Numeric({ minimum: 1, maximum: 100 })) }) }
  )
