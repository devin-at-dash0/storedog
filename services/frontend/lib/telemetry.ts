// Browser telemetry via the Dash0 Web SDK (OTLP over HTTP).
// By default the SDK ships telemetry to the same-origin `/otlp` path, which the
// nginx reverse proxy forwards to the OpenTelemetry Collector, so no ingest
// token has to be exposed in the browser bundle.
import {
  init,
  sendEvent,
  reportError,
  identify,
  addSignalAttribute,
  terminateSession,
} from '@dash0/sdk-web'

const tracedUrls = [
  /https:\/\/.*\.env\.play\.instruqt\.com/,
  /https:\/\/.*\.instruqt\.io/,
  /^http:\/\/localhost(:\d+)?$/,
  /.*/,
]

export function initTelemetry() {
  init({
    serviceName: process.env.NEXT_PUBLIC_OTEL_SERVICE_NAME || 'store-frontend',
    serviceNamespace: 'storedog',
    serviceVersion: process.env.NEXT_PUBLIC_FRONTEND_VERSION || '1.0.0',
    environment:
      process.env.NEXT_PUBLIC_DEPLOYMENT_ENVIRONMENT_NAME || 'development',
    endpoint: {
      url: new URL(
        process.env.NEXT_PUBLIC_OTEL_ENDPOINT || '/otlp',
        window.location.origin
      ).toString(),
      authToken: process.env.NEXT_PUBLIC_DASH0_AUTH_TOKEN || '',
    },
    propagators: [{ type: 'tracecontext', match: tracedUrls }],
    propagateTraceHeadersCorsURLs: tracedUrls,
    ignoreErrorMessages: [
      /The resource you were looking for could not be found\./,
    ],
  })
}

export { sendEvent, reportError, identify, addSignalAttribute, terminateSession }
