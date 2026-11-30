// The Swagger page (P2) must list every endpoint in Part B, and every $ref must resolve.
// A missing endpoint is easy to miss by eye: two blocks that document the same path with
// different spellings (/listings and /api/listings) used to overwrite each other.
import { describe, expect, it } from 'vitest'
import { buildSpec } from '../src/docs/openapi.js'

const PART_B = [
  'GET /api/listings',
  'GET /api/listings/featured',
  'GET /api/listings/new',
  'GET /api/listings/{id}',
  'GET /api/courses',
  'GET /api/courses/{code}',
  'POST /api/listings/{id}/offers',
  'GET /api/offers',
  'POST /api/listings',
  'PATCH /api/listings/{id}',
  'DELETE /api/listings/{id}',
  'GET /api/listings/mine',
  'PATCH /api/offers/{id}',
  'POST /api/auth/register',
  'POST /api/auth/login',
  'GET /api/auth/me',
  'POST /api/auth/logout',
  'GET /api/users/{id}',
  'PATCH /api/users/me',
  'DELETE /api/users/me',
  'POST /api/uploads',
  'GET /api/health',
]
const METHODS = ['get', 'post', 'put', 'patch', 'delete']

describe('OpenAPI document', () => {
  const spec = buildSpec()

  it('documents every endpoint in Part B', () => {
    const ops = Object.entries(spec.paths).flatMap(([path, item]) =>
      METHODS.filter((m) => item[m]).map((m) => `${m.toUpperCase()} ${path}`),
    )
    expect(PART_B.filter((op) => !ops.includes(op))).toEqual([])
  })

  it('every $ref points at something that exists', () => {
    const broken = []
    const walk = (node) => {
      if (!node || typeof node !== 'object') return
      for (const [key, value] of Object.entries(node)) {
        if (key !== '$ref') walk(value)
        else if (
          !value
            .split('/')
            .slice(1)
            .reduce((cur, part) => cur?.[part], spec)
        ) {
          broken.push(value)
        }
      }
    }
    walk(spec)
    expect(broken).toEqual([])
  })
})
