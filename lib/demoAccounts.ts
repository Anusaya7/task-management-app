// Local development demo accounts only.
// Values come from .env (DEMO_*). Do not reuse these credentials in production.

const fallbackPassword = 'Korals-Demo-Local-2026!'

export const DEMO_PASSWORD =
  process.env.DEMO_PASSWORD?.trim() || fallbackPassword

export const DEMO_DIRECTOR_EMAIL =
  process.env.DEMO_DIRECTOR_EMAIL?.trim().toLowerCase() || 'director@company.com'

export const DEMO_PROJECT_HEAD_EMAIL =
  process.env.DEMO_PROJECT_HEAD_EMAIL?.trim().toLowerCase() || 'projecthead@company.com'

export const DEMO_EMPLOYEE_EMAIL =
  process.env.DEMO_EMPLOYEE_EMAIL?.trim().toLowerCase() || 'employee@company.com'

export type DemoAccountCreds = {
  email: string
  password: string
  role: 'Director' | 'Project Head' | 'Employee'
  firstName: string
  lastName: string
}

export function getDemoAccounts(): DemoAccountCreds[] {
  return [
    {
      email: DEMO_DIRECTOR_EMAIL,
      password: DEMO_PASSWORD,
      role: 'Director',
      firstName: 'Director',
      lastName: 'Account'
    },
    {
      email: DEMO_PROJECT_HEAD_EMAIL,
      password: DEMO_PASSWORD,
      role: 'Project Head',
      firstName: 'Project',
      lastName: 'Head'
    },
    {
      email: DEMO_EMPLOYEE_EMAIL,
      password: DEMO_PASSWORD,
      role: 'Employee',
      firstName: 'Demo',
      lastName: 'Employee'
    }
  ]
}
