import { randomUUID } from 'crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { dirname } from 'path'
import type { AgentChat } from '../shared/agent'

/** One conversation. Muni keeps it, so it outlives the CLIs' own sessions. */
export interface Chat extends AgentChat {
  /** Claude Code's session, when `started`: it remembers the messages so far by itself. */
  sessionId: string
  started: boolean
  /** Codex's session that knows the messages so far, and a hash of the document text it was sent. */
  codex?: { id: string; document: string }
}

const newChat = (): Chat => ({
  sessionId: randomUUID(),
  started: false,
  messages: [],
  pending: null
})

/** Each document's conversations, one file per document. The first is the one it shows. */
export class Chats {
  private lists = new Map<string, Chat[]>()

  constructor(private fileOf: (path: string) => string) {}

  list(path: string): Chat[] {
    let list = this.lists.get(path)
    if (!list) {
      list = this.read(path)
      if (!list.length) list.push(newChat())
      this.lists.set(path, list)
    }
    return list
  }

  /** Shows an earlier conversation, or a new one; the others stay in the list. */
  open(path: string, chat: Chat = newChat()): void {
    const rest = this.list(path).filter((other) => other !== chat && other.messages.length)
    this.lists.set(path, [chat, ...rest])
    this.save(path, chat)
  }

  /** Whether this question is being answered in any conversation. */
  isPending(id: string): boolean {
    return this.pending().includes(id)
  }

  pending(): string[] {
    return [...this.lists.values()].flat().flatMap((chat) => chat.pending ?? [])
  }

  /** Saves the document's conversations, unless `chat` was deleted while its answer came. */
  save(path: string, chat: Chat): void {
    const list = this.lists.get(path)
    const chats = list?.filter((other) => other.messages.length)
    if (!list?.includes(chat) || !chats?.length) return
    const file = this.fileOf(path)
    try {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(`${file}.tmp`, JSON.stringify({ path, chats }))
      renameSync(`${file}.tmp`, file)
    } catch (error) {
      console.warn('Could not save the conversations:', error)
    }
  }

  /** Forgets every conversation; the caller deletes the files. */
  clear(): void {
    this.lists.clear()
  }

  private read(path: string): Chat[] {
    try {
      const saved = JSON.parse(readFileSync(this.fileOf(path), 'utf8'))
      if (saved.path !== path) return []
      // A file from when a document had a single conversation is that conversation.
      const chats: Chat[] = Array.isArray(saved.chats) ? saved.chats : [saved]
      return chats
        .filter((chat) => Array.isArray(chat?.messages) && chat.messages.length)
        .map((chat) => ({ ...newChat(), ...chat, pending: null }))
    } catch {
      return [] // Never asked about, or a damaged file.
    }
  }
}
