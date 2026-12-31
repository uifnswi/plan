import { httpAuthRepository, httpRepository } from './httpRepository'
import { mockAuthRepository, mockRepository } from './mock/mockRepository'
import type { AuthRepository, PlannerRepository } from './repository'

/** true면 화면에 예시 데이터임을 알린다. */
export const isMock = import.meta.env.VITE_DATA_SOURCE !== 'http'
export const repository: PlannerRepository = isMock ? mockRepository : httpRepository
export const authRepository: AuthRepository = isMock ? mockAuthRepository : httpAuthRepository
