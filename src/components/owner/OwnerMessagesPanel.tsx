import React, { useMemo, useState } from 'react';
import {
  Check,
  Mail,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type {
  OwnerDirectMessage,
  OwnerDirectMessageStatus,
} from '../../types/smartreport';
import {
  countUnreadOwnerMessages,
  detectContactReplyLink,
} from '../../utils/ownerContact';
import { ActionNotice } from '../ActionNotice';

function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso || '—';
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function OwnerMessagesPanel({
  messages,
  onMarkStatus,
  onDeleteMessage,
  onRefreshMessages,
}: {
  messages: OwnerDirectMessage[];
  onMarkStatus?: (id: string, status: OwnerDirectMessageStatus) => Promise<void>;
  onDeleteMessage?: (id: string) => Promise<void>;
  onRefreshMessages?: () => Promise<void>;
}) {
  const [filter, setFilter] = useState<'All' | OwnerDirectMessageStatus>('All');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<{ message: string; kind: 'success' | 'error' } | null>(null);

  const unreadCount = useMemo(() => countUnreadOwnerMessages(messages), [messages]);
  const readCount = messages.length - unreadCount;

  const filtered = useMemo(() => {
    if (filter === 'All') return messages;
    return messages.filter((m) => m.status === filter);
  }, [messages, filter]);

  const handleToggleRead = async (msg: OwnerDirectMessage) => {
    if (!onMarkStatus) return;
    const nextStatus: OwnerDirectMessageStatus = msg.status === 'Unread' ? 'Read' : 'Unread';
    setBusyId(msg.id);
    setNotice(null);
    try {
      await onMarkStatus(msg.id, nextStatus);
      setNotice({
        message: nextStatus === 'Read' ? 'Marked as read.' : 'Marked as unread.',
        kind: 'success',
      });
    } catch {
      setNotice({
        message: 'Could not update message status. Please try again.',
        kind: 'error',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (!onDeleteMessage) return;
    setBusyId(id);
    setNotice(null);
    try {
      await onDeleteMessage(id);
      setConfirmDeleteId(null);
      setNotice({ message: 'Message deleted.', kind: 'success' });
    } catch {
      setNotice({
        message: 'Could not delete message right now. Please try again.',
        kind: 'error',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRefresh = async () => {
    if (!onRefreshMessages || refreshing) return;
    setRefreshing(true);
    setNotice(null);
    try {
      await onRefreshMessages();
    } catch {
      setNotice({ message: 'Unable to refresh messages right now.', kind: 'error' });
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0F2A44]">Messages</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Direct short messages submitted from the SmartReport public Home Page.
          </p>
        </div>
        {onRefreshMessages && (
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleRefresh()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
        )}
      </div>

      {notice && (
        <ActionNotice
          message={notice.message}
          kind={notice.kind}
          duration={notice.kind === 'error' ? '6s' : '4s'}
          onDismiss={() => setNotice(null)}
        />
      )}

      {/* Summary & Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['All', messages.length],
              ['Unread', unreadCount],
              ['Read', readCount],
            ] as const
          ).map(([tab, count]) => {
            const active = filter === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors ${
                  active
                    ? 'bg-[#0F2A44] text-white border-[#0F2A44]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {tab} ({count})
              </button>
            );
          })}
        </div>
        <span className="text-xs text-slate-500">
          {unreadCount > 0 ? `${unreadCount} unread message${unreadCount === 1 ? '' : 's'}` : 'All caught up'}
        </span>
      </div>

      {/* Messages List */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <MessageSquare className="w-8 h-8 text-slate-300 mx-auto" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-800">
            {filter === 'All' ? 'No direct messages yet' : `No ${filter.toLowerCase()} messages`}
          </p>
          <p className="text-xs text-slate-500">
            Messages sent through the Home Page direct message box appear here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((msg) => {
            const isUnread = msg.status === 'Unread';
            const isBusy = busyId === msg.id;
            const replyLink = detectContactReplyLink(
              msg.senderContact,
              `Hello ${msg.senderName}, thank you for contacting SmartReport support.`
            );

            return (
              <article
                key={msg.id}
                className={`bg-white border rounded-xl p-5 space-y-3 transition-colors ${
                  isUnread ? 'border-blue-300 border-l-4 border-l-[#0F2A44]' : 'border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-950 break-words">
                        {msg.senderName}
                      </h3>
                      <span
                        className={`text-[11px] font-bold uppercase tracking-wider ${
                          isUnread ? 'text-blue-900' : 'text-slate-500'
                        }`}
                      >
                        {isUnread ? 'Unread' : 'Read'}
                      </span>
                    </div>
                    {msg.senderContact && (
                      <p className="text-xs text-slate-600 break-all">
                        Contact: <span className="font-medium text-slate-800">{msg.senderContact}</span>
                      </p>
                    )}
                  </div>
                  <time className="text-[11px] font-mono text-slate-500 shrink-0">
                    {formatMessageTime(msg.createdAt)}
                  </time>
                </div>

                <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-line bg-slate-50 border border-slate-100 rounded-lg p-3.5">
                  {msg.message}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {replyLink && (
                      <a
                        href={replyLink.href}
                        target={replyLink.kind === 'whatsapp' ? '_blank' : undefined}
                        rel={replyLink.kind === 'whatsapp' ? 'noopener noreferrer' : undefined}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md text-white transition-colors ${
                          replyLink.kind === 'whatsapp'
                            ? 'bg-emerald-700 hover:bg-emerald-800'
                            : 'bg-[#0F2A44] hover:bg-[#163A5F]'
                        }`}
                      >
                        {replyLink.kind === 'whatsapp' ? (
                          <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {replyLink.label}
                      </a>
                    )}
                    {onMarkStatus && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleRead(msg)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        {isUnread ? 'Mark as Read' : 'Mark as Unread'}
                      </button>
                    )}
                  </div>

                  {onDeleteMessage && (
                    <div>
                      {confirmDeleteId === msg.id ? (
                        <div className="inline-flex items-center gap-2">
                          <span className="text-xs text-red-700 font-medium">Delete message?</span>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDelete(msg.id)}
                            className="px-2.5 py-1 text-xs font-semibold rounded-md bg-red-700 text-white hover:bg-red-800 disabled:opacity-50"
                          >
                            {isBusy ? 'Deleting...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 text-slate-700 hover:bg-slate-50"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(msg.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-red-200 text-red-700 hover:bg-red-50 disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
