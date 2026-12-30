'use client'

import type { Question, QuestionStatus } from '@/lib/types'
import type { ExamPaperName } from '@/lib/examPaperOrder'
import { PassageTable } from '@/components/passage-table'
import { QuestionImages } from '@/components/question-images'
import { DrawLayer, type DrawBoard } from '@/components/quiz/draw-layer'
import { SubItemList } from '@/components/quiz/sub-item-list'
import { confusionLabels } from '@/lib/subChoices'
import { isMultiAnswer, selectedLabels, NO_ANSWER } from '@/lib/answers'

/** 한 쪽에 싣는 문제 수. 실제 시험지가 한 쪽에 3~4문제라 4개로 잡는다(2단이라 왼쪽 2, 오른쪽 2) */
const QUESTIONS_PER_PAGE = 4

export interface PaperItem {
  question: Question
  userAnswer: string | null
  status: QuestionStatus
  confusedWith: string[]
}

export interface PaperLabel {
  paper: ExamPaperName
  no: number
}

interface Props {
  items: PaperItem[]
  labels: PaperLabel[]
  board: DrawBoard
  /** 그림 레이어 키에 쓴다. 세션이 다르면 그림이 섞이지 않게 */
  boardKey: string
  title: string
  timeLeft: number | null
  isTimeCritical: boolean
  unansweredWarning: boolean
  unansweredCount: number
  onAnswer: (index: number, label: string) => void
  onNoAnswer: (index: number) => void
  onStatus: (index: number, status: QuestionStatus) => void
  onToggleConfused: (index: number, label: string) => void
  onSubmit: () => void
  onExit: () => void
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

// 시험지 분류(공법·민사법·형사법)가 바뀌는 곳에서 쪽을 새로 시작한다
function paginate(labels: PaperLabel[]): number[][] {
  const pages: number[][] = []
  let cur: number[] = []
  labels.forEach((lb, i) => {
    const prev = cur.length ? labels[cur[cur.length - 1]] : null
    if (cur.length >= QUESTIONS_PER_PAGE || (prev && prev.paper !== lb.paper)) {
      pages.push(cur)
      cur = []
    }
    cur.push(i)
  })
  if (cur.length) pages.push(cur)
  return pages
}

export function PaperExam({
  items,
  labels,
  board,
  boardKey,
  title,
  timeLeft,
  isTimeCritical,
  unansweredWarning,
  unansweredCount,
  onAnswer,
  onNoAnswer,
  onStatus,
  onToggleConfused,
  onSubmit,
  onExit,
}: Props) {
  const pages = paginate(labels)
  const answeredCount = items.length - items.filter((i) => i.userAnswer === null).length

  function jump(index: number) {
    document.getElementById(`paper-q-${index}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* 위에 붙어 따라다니는 줄. 시간·진행·나가기 */}
      <div className="sticky top-0 z-30 flex items-center justify-between rounded-xl border border-border bg-card/95 px-4 py-2.5 text-sm shadow-sm backdrop-blur">
        <span className="text-muted-foreground">
          {title}
          <span className="ml-2 text-xs">
            ({answeredCount}/{items.length} 답변)
          </span>
        </span>
        {timeLeft !== null && (
          <span className={`font-mono font-bold ${isTimeCritical ? 'animate-pulse text-red-400' : 'text-foreground'}`}>
            {fmt(timeLeft)}
          </span>
        )}
        <button
          onClick={onExit}
          className="rounded border border-border px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          임시저장 후 나가기
        </button>
      </div>

      {pages.map((idxs, pageNo) => {
        const first = labels[idxs[0]]
        const startsPaper = pageNo === 0 || labels[pages[pageNo - 1][0]].paper !== first.paper
        return (
          <DrawLayer
            key={pageNo}
            board={board}
            questionId={`${boardKey}-page-${pageNo}`}
            className="rounded-xl border border-border bg-card p-4 shadow-sm md:p-6"
          >
            <div className="mb-3 flex items-start justify-between border-b border-border pb-2">
              <div>
                {startsPaper && (
                  <span className="inline-block rounded border border-border bg-muted px-6 py-1.5 text-base font-bold tracking-[0.5em] text-foreground">
                    {first.paper.split('').join(' ')}
                  </span>
                )}
              </div>
              <span className="rounded border-2 border-foreground/60 px-3 py-0.5 text-sm font-bold text-foreground">
                {pageNo + 1}쪽
              </span>
            </div>

            <div className="md:columns-2 md:gap-x-8 md:[column-rule:1px_solid_var(--border)]">
              {idxs.map((index) => (
                <QuestionBlock
                  key={items[index].question.id}
                  index={index}
                  item={items[index]}
                  label={labels[index]}
                  onAnswer={onAnswer}
                  onNoAnswer={onNoAnswer}
                  onStatus={onStatus}
                  onToggleConfused={onToggleConfused}
                />
              ))}
            </div>
          </DrawLayer>
        )
      })}

      {unansweredWarning && (
        <div className="rounded-lg border border-red-700/40 bg-red-900/30 px-4 py-3 text-sm text-red-300">
          ⚠ 아직 {unansweredCount}개 문제에 답을 선택하지 않았습니다.
        </div>
      )}

      {/* 번호를 누르면 그 문제로 간다. 안 푼 문제는 채점을 눌렀을 때 붉게 보인다 */}
      <div className="flex flex-wrap justify-center gap-1">
        {items.map((it, idx) => (
          <button
            key={idx}
            onClick={() => jump(idx)}
            title={`${labels[idx].paper} 문 ${labels[idx].no}`}
            className={`h-6 min-w-6 rounded px-1 text-xs font-medium transition-all ${
              it.userAnswer !== null
                ? 'bg-muted-foreground/30 text-foreground'
                : unansweredWarning
                  ? 'bg-red-900/50 text-red-300'
                  : 'bg-muted text-muted-foreground'
            }`}
          >
            {labels[idx].no}
          </button>
        ))}
      </div>

      <button
        onClick={onSubmit}
        className="w-full rounded-lg bg-emerald-600 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
      >
        채점하기
      </button>
    </div>
  )
}

function QuestionBlock({
  index,
  item,
  label,
  onAnswer,
  onNoAnswer,
  onStatus,
  onToggleConfused,
}: {
  index: number
  item: PaperItem
  label: PaperLabel
  onAnswer: (index: number, label: string) => void
  onNoAnswer: (index: number) => void
  onStatus: (index: number, status: QuestionStatus) => void
  onToggleConfused: (index: number, label: string) => void
}) {
  const q = item.question
  const picked = selectedLabels(item.userAnswer)
  const isMulti = isMultiAnswer(q.answer)
  const isNoAnswerQuestion = q.answer?.trim() === NO_ANSWER
  const isNoAnswer = item.userAnswer?.trim() === NO_ANSWER

  // 그리기를 켜 두면 캔버스가 쪽 전체를 덮어 누를 곳이 막힌다. 눌러야 하는 곳은 전부 relative z-10 으로 올린다
  return (
    <div id={`paper-q-${index}`} className="mb-6 break-inside-avoid scroll-mt-16">
      <p className="mb-1 text-sm font-bold text-foreground">문 {label.no}.</p>
      <p className="whitespace-pre-wrap text-[13px] leading-[1.75] text-foreground">{q.passage}</p>
      <div className="mt-1.5">
        <SubItemList question={q} small />
      </div>
      {q.passageTable && q.passageTable.length > 0 && (
        <div className="mt-2">
          <PassageTable tables={q.passageTable} />
        </div>
      )}
      <QuestionImages questionId={q.id} imageIds={q.images} poolId={q.poolId} readOnly />
      {isMulti && (
        <p className="mt-1 text-xs font-medium text-amber-600 dark:text-amber-400">복수정답 문제예요 — 정답인 선지를 모두 고르세요</p>
      )}
      {isNoAnswerQuestion && (
        <p className="mt-1 text-xs font-medium text-amber-600 dark:text-amber-400">
          정답이 없는 문제예요 — 아래 &apos;정답 없음&apos;을 고르세요
        </p>
      )}

      <div className="mt-2 space-y-0.5">
        {q.choices.map((c) => {
          const on = picked.includes(c.label)
          return (
            <button
              key={c.label}
              type="button"
              aria-pressed={on}
              onClick={() => onAnswer(index, c.label)}
              className={`relative z-10 flex w-full items-start gap-1.5 rounded-md px-1.5 py-1 text-left text-[13px] leading-[1.7] transition-colors ${
                on ? 'bg-primary/10 text-foreground' : 'text-foreground hover:bg-muted/60'
              }`}
            >
              <span
                className={`shrink-0 font-semibold ${
                  on ? 'rounded-full bg-primary px-1 text-primary-foreground' : 'text-primary'
                }`}
              >
                {c.label}
              </span>
              <span className="min-w-0 flex-1">{c.text}</span>
            </button>
          )
        })}
      </div>

      {isNoAnswerQuestion && (
        <label className="relative z-10 mt-1 flex cursor-pointer items-center gap-1.5 text-sm">
          <input
            type="checkbox"
            checked={isNoAnswer}
            onChange={() => onNoAnswer(index)}
            className="accent-[oklch(0.65_0.2_290)]"
          />
          <span className="font-medium text-foreground">정답 없음</span>
        </label>
      )}

      <div className="mt-1.5 flex gap-3">
        {(['헷갈림', '찍음'] as QuestionStatus[]).map((s) => (
          <label key={s} className="relative z-10 flex cursor-pointer items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              checked={item.status === s}
              onChange={() => onStatus(index, s)}
              className="accent-[oklch(0.65_0.2_290)]"
            />
            <span className="text-muted-foreground">{s}</span>
          </label>
        ))}
      </div>

      {item.status && (
        <div className="relative z-10 mt-1 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">
            {item.status === '찍음'
              ? `어느 ${confusionLabels(q).kind} 사이에서 찍었나요?`
              : `어느 ${confusionLabels(q).kind}와 헷갈렸나요?`}
          </span>
          {confusionLabels(q).labels.map((l) => {
            const on = item.confusedWith.includes(l)
            return (
              <button
                key={l}
                type="button"
                aria-pressed={on}
                onClick={() => onToggleConfused(index, l)}
                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                  on
                    ? 'border-amber-500 bg-amber-100 text-amber-900 dark:bg-amber-900/30 dark:text-amber-300'
                    : 'border-border text-muted-foreground hover:border-amber-500/60'
                }`}
              >
                {l}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
