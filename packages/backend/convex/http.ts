import { httpRouter } from 'convex/server'

import { authComponent, createAuth } from './auth'
import { webhookHttp as dodoWebhook } from './billing'
import { unsubscribeHttp } from './digest'
import { receiveHttp } from './inbox'
import { serveHttp as receiptHttp } from './receipts'

const http = httpRouter()

authComponent.registerRoutes(http, createAuth)

// Forwarded emails for the inbox (see inbox.ts).
http.route({ path: '/inbound-email', method: 'POST', handler: receiveHttp })

// Receipt files, through links `receipts.forExpense` signs (see receipts.ts).
http.route({ path: '/receipt', method: 'GET', handler: receiptHttp })

// Dodo Payments' subscription webhooks, for Settlr Pro (see billing.ts).
http.route({ path: '/dodo/webhook', method: 'POST', handler: dodoWebhook })

// The weekly digest's unsubscribe link (see digest.ts).
http.route({ path: '/unsubscribe', method: 'GET', handler: unsubscribeHttp })
http.route({ path: '/unsubscribe', method: 'POST', handler: unsubscribeHttp })

export default http
