import { Inngest } from 'inngest'
import { JobHealthMiddleware } from '@/inngest/jobHealth'

export const inngest = new Inngest({
  id: 'adminos',
  name: 'AdminOS',
  middleware: [JobHealthMiddleware],
})
