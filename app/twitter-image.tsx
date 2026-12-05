import { ImageResponse } from 'next/og'

export const alt = 'AdminOS — Your whole business in one app. Invoicing. Payroll. Staff. Clients.'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

// Re-use same image for Twitter card
export { default } from './opengraph-image'
