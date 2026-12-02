import { setupServer } from 'msw/node'
import { MOCK_CONNECTION } from '../api/connection'
import { createDb, type MockDb, type Scenario } from './data'
import { createHandlers } from './handlers'

export function createMockServer(scenario: Scenario = 'default'): { server: ReturnType<typeof setupServer>; db: MockDb } {
  const db = createDb(scenario)
  return { server: setupServer(...createHandlers(db, MOCK_CONNECTION.baseUrl, MOCK_CONNECTION.token)), db }
}
