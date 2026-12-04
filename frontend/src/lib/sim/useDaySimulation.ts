"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_SCENARIO, ECON, USER_ID, simulateDay, type Scenario, type UserProfile } from "./engine";
import { settleNode, settleSociety } from "./settlement";

export type Speed = 1 | 2 | 4;
const LAST = ECON.STEPS - 1;

/**
 * Drives the timelapse: computes the whole day once, then advances a cursor.
 * At speed 1 a half-hour step lasts ~700ms, so a full day plays in ~34s.
 */
export function useDaySimulation(profile: UserProfile, initialScenario: Scenario = DEFAULT_SCENARIO) {
  const [scenario, setScenario] = useState<Scenario>(initialScenario);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const cursorRef = useRef(0);
  const day = useMemo(() => simulateDay(profile, scenario), [profile, scenario]);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      if (cursorRef.current >= LAST) { setPlaying(false); return; }
      cursorRef.current += 1;
      setCursor(cursorRef.current);
    }, 700 / speed);
    return () => window.clearInterval(id);
  }, [playing, speed]);

  const go = useCallback((s: number) => { cursorRef.current = Math.max(0, Math.min(LAST, s)); setCursor(cursorRef.current); }, []);
  const play = useCallback(() => { if (cursorRef.current >= LAST) go(0); setPlaying(true); }, [go]);
  const pause = useCallback(() => setPlaying(false), []);
  const reset = useCallback(() => { setPlaying(false); go(0); }, [go]);
  const seek = useCallback((s: number) => go(s), [go]);
  const skipToEnd = useCallback(() => { setPlaying(false); go(LAST); }, [go]);
  const restartWith = useCallback((next: Scenario) => { setScenario(next); go(0); setPlaying(true); }, [go]);

  const step = day.steps[cursor];
  const finished = cursor >= LAST;
  const totals = useMemo(() => settleNode(day, USER_ID, cursor), [day, cursor]);
  const society = useMemo(() => settleSociety(day, cursor), [day, cursor]);
  const decisions = useMemo(() => day.steps.slice(0, cursor + 1).flatMap(s => s.decisions), [day, cursor]);
  const trades = useMemo(() => day.steps.slice(0, cursor + 1).flatMap(s => s.trades), [day, cursor]);

  return { day, step, cursor, playing, speed, finished, scenario, totals, society, decisions, trades, setSpeed, setScenario, play, pause, reset, seek, skipToEnd, restartWith };
}

export type DaySim = ReturnType<typeof useDaySimulation>;
