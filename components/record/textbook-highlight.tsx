'use client'

import { useMemo, useState, useEffect } from 'react'
import { auth } from '@/lib/firebase'
import { getAppMode } from '@/lib/appMode'
import { renderHighlighted, type Highlight } from '@/lib/highlights'
import { answerField, parseBlockHtml } from '@/lib/caseStudy/answerFormats'
import { sanitizeNote } from '@/lib/record/sanitizeNote'
import { alignClass, isNumberedHeading, paragraphClass, paragraphFirstLineEm, paragraphPadding, type NoteBlock } from '@/lib/record/notes'
import { HighlightEditor } from '@/components/highlight-editor'
import { NoteTable } from '@/components/record/notes-viewer'
import { fetchCaseHighlights, saveCaseHighlights, type CaseHighlightRecord } from '@/lib/firebaseServices/caseHighlights'

// 이 기기 사본. 사례형(lawpass_casehl_*)·선택형(lawpass_highlights_*)과 겹치지 않는 이름
const localKey = (uid: string | null, mode: string, id: string) => `lawpass_recordhl_${uid ?? 'guest'}_${mode}_${id}`

function readLocal(key: string): CaseHighlightRecord | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as CaseHighlightRecord) : null
  } catch {
    return null
  }
}
function writeLocal(key: string, record: CaseHighlightRecord) {
  try {
    localStorage.setItem(key, JSON.stringify(record))
  } catch {
    // 저장소가 막혀도 원격 저장은 한다
  }
}

// <sup>12)</sup> → ¹²⁾ — 형광펜은 글자로 그리므로 위첨자 태그를 위첨자 글자로 바꿔 각주 번호 모양을 지킨다
const SUP: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', ')': '⁾', '(': '⁽' }
const supText = (html: string) => html.replace(/<sup>([^<]*)<\/sup>/gi, (_, s: string) => s.replace(/[0-9()]/g, (ch) => SUP[ch] ?? ch))

/**
 * 기록형 교재 모범답안(글)에 선택형·사례형과 같은 형광펜·펜 자동표시를 붙인다.
 *  - 문단마다 field 하나(a{i}@{글자 해시}). 굵게·밑줄 같은 기존 서식은 글자 위에 그대로 깔린다
 *  - 표시는 카드 id 로 저장된다: 이 기기에 먼저 쓰고 Firestore(caseHighlights)에 올린다. 열 때 원격이 더 새것이면 받아서 다시 그린다
 *  - 표 블록은 글자 표시 없이 그대로 보인다
 */
export function HighlightedTextbook({ cardId, blocks }: { cardId: string; blocks: NoteBlock[] }) {
  const mode = getAppMode()
  const uid = auth.currentUser?.uid ?? null
  const docId = `record-${cardId}`
  const key = localKey(uid, mode, cardId)
  // 원격 표시를 받았을 때 편집기를 새로 띄워 다시 읽게 한다
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!uid) return
    let alive = true
    fetchCaseHighlights(uid, mode, docId)
      .then((remote) => {
        if (!alive) return
        const local = readLocal(key)
        if (remote && (!local || remote.updatedAt > local.updatedAt)) {
          writeLocal(key, remote)
          setVersion((v) => v + 1)
        } else if (local && (!remote || local.updatedAt > remote.updatedAt)) {
          // 지난번에 올리지 못한 이 기기 표시
          saveCaseHighlights(uid, mode, docId, local).catch(() => {})
        }
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [uid, mode, docId, key])

  const load = () => readLocal(key)?.highlights ?? []
  const save = (highlights: Highlight[]) => {
    const record: CaseHighlightRecord = { ...readLocal(key), highlights, updatedAt: Date.now() }
    writeLocal(key, record)
    if (uid) saveCaseHighlights(uid, mode, docId, record).catch(() => {})
  }

  // 문단마다 (field, 글자, 기본 서식). 화면에서 읽을 때만 바꾼다
  const parsed = useMemo(
    () =>
      (blocks ?? []).map((b, i) => {
        if (b?.t === 'table') return null
        const p = parseBlockHtml(supText(sanitizeNote(b?.h ?? '')))
        return { ...p, field: answerField(i, p.text) }
      }),
    [blocks]
  )

  return (
    <HighlightEditor key={`${cardId}:${version}`} questionId={docId} load={load} save={save} className="case-hl">
      {({ highlights, remove, fieldRef }) => (
        <>
          {(blocks ?? []).map((b, i) => {
            const p = parsed[i]
            if (!p || b?.t === 'table') return b?.t === 'table' ? <NoteTable key={i} b={b} /> : null
            return (
              <p
                key={i}
                className={`note-p text-sm leading-relaxed ${alignClass(b?.al)} ${paragraphClass(b)} ${isNumberedHeading(b) ? 'note-num' : ''}`}
                style={{
                  paddingLeft: `${paragraphPadding(b)}rem`,
                  ...(paragraphFirstLineEm(b) > 0 && { textIndent: `${paragraphFirstLineEm(b)}em` }),
                }}
              >
                <span ref={fieldRef(p.field)} className={`select-text ${p.text.includes('\n') ? 'whitespace-pre-line' : ''}`}>
                  {renderHighlighted(p.text, p.field, highlights, remove, [], p.formats)}
                </span>
              </p>
            )
          })}
        </>
      )}
    </HighlightEditor>
  )
}
