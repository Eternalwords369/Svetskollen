'use client'

import { useRouter } from 'next/navigation'
import { setProjectStatus } from '@/app/actions/projects'
import { projectStatusLabel } from '@/lib/labels'
import { PROJECT_STATUSES, type ProjectStatus } from '@/lib/types'
import { useSubmit } from './forms/use-submit'
import { inputCls } from './ui'

export function ProjectStatusSelect({ projectId, status }: { projectId: string; status: ProjectStatus }) {
  const router = useRouter()
  const { pending, message, submit } = useSubmit()
  return (
    <label className="block space-y-1 text-sm font-medium">
      Projektstatus
      <select
        defaultValue={status}
        disabled={pending}
        className={inputCls}
        onChange={(e) => submit(() => setProjectStatus(projectId, e.target.value as ProjectStatus), () => router.refresh())}
      >
        {PROJECT_STATUSES.map((s) => (
          <option key={s} value={s}>
            {projectStatusLabel[s]}
          </option>
        ))}
      </select>
      {message && <span className="text-bad">{message}</span>}
    </label>
  )
}
