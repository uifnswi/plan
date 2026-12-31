import { httpAuthRepository, httpRepository } from './httpRepository'
import { mockAuthRepository, mockRepository } from './mock/mockRepository'
import type { AuthRepository, PlannerRepository } from './repository'
import { supabaseAuthRepository, supabaseRepository } from './supabaseRepository'

/** true면 화면에 예시 데이터임을 알린다. */
const source = import.meta.env.VITE_DATA_SOURCE
export const isMock = source !== 'http' && source !== 'supabase'
export const repository: PlannerRepository = source === 'supabase' ? supabaseRepository : isMock ? mockRepository : httpRepository
export const authRepository: AuthRepository = source === 'supabase' ? supabaseAuthRepository : isMock ? mockAuthRepository : httpAuthRepository
