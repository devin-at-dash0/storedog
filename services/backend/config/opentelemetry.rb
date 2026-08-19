# Configured from config/application.rb rather than config/initializers, because the
# Action Pack instrumentation inserts the Rack tracing middleware from a railtie
# `before_initialize` hook, which has already run by the time initializers are loaded.
require 'opentelemetry/sdk'
require 'opentelemetry/exporter/otlp'
require 'opentelemetry/instrumentation/all'

OpenTelemetry::SDK.configure do |c|
  c.service_name = ENV['OTEL_SERVICE_NAME'] || (ENV['WORKER'] == 'true' ? 'store-worker' : 'store-backend')

  if ENV['WORKER'] == 'true'
    c.use 'OpenTelemetry::Instrumentation::Sidekiq', span_naming: :job_class
  end

  c.use 'OpenTelemetry::Instrumentation::ActionPack'
  c.use 'OpenTelemetry::Instrumentation::ActionView'
  c.use 'OpenTelemetry::Instrumentation::ActiveRecord'
  c.use 'OpenTelemetry::Instrumentation::ActiveJob'
  c.use 'OpenTelemetry::Instrumentation::ActiveSupport'
  c.use 'OpenTelemetry::Instrumentation::PG'
  c.use 'OpenTelemetry::Instrumentation::Redis'
  c.use 'OpenTelemetry::Instrumentation::Faraday'
  c.use 'OpenTelemetry::Instrumentation::Net::HTTP'
end
