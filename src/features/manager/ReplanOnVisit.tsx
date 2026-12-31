import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useActiveProject, useToday } from '@/data/hooks'
import { replanMissedTasks } from '@/data/supabaseRepository'
import { notify } from '@/lib/notify'

export function ReplanOnVisit() {
  const project = useActiveProject()
  const today = useToday()
  const client = useQueryClient()
  useQuery({
    queryKey: ['replan', project.id, today],
    enabled: Boolean(project.autoReplan) && project.status === 'active',
    staleTime: Infinity,
    refetchOnReconnect: true,
    queryFn: async () => {
      const outcome = await replanMissedTasks(project.id, today)
      if (outcome.moved) {
        void Promise.all(['tasks', 'report', 'plan-history'].map((key) => client.invalidateQueries({ queryKey: [key] })))
        notify(`미완료 일정 ${outcome.moved}개를 옮겼어요.`)
      }
      if (outcome.unplaced) notify(`옮기지 못한 일정이 ${outcome.unplaced}개 남아 있어요.`)
      return outcome
    },
  })
  return null
}
