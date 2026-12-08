import type { ServerStatus } from '../../../shared/types'

interface ServerStatusPillProps {
  status: ServerStatus | null
  compact?: boolean
}

export function ServerStatusPill({ status, compact = false }: ServerStatusPillProps) {
  const online = Boolean(status?.online)
  return (
    <div
      className={`server-pill ${online ? 'is-online' : 'is-offline'} ${
        compact ? 'server-pill--compact' : ''
      }`}
      title={status?.error ?? (online ? '服务器在线' : '服务器状态未知')}
    >
      <span className="server-pill__pulse" />
      <span className="server-pill__text">
        {online ? '在线' : status ? '离线' : '待连接'}
      </span>
      {!compact && status?.online && (
        <span className="server-pill__players">
          {status.playersOnline}
          <span>/</span>
          {status.playersMax}
        </span>
      )}
      {!compact && status?.online && status.latencyMs !== null && (
        <span className="server-pill__latency">{status.latencyMs}ms</span>
      )}
    </div>
  )
}
