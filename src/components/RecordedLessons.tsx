import React, { useState } from 'react';
import { PlayCircle } from 'lucide-react';
import { recordings } from '../data/recordings';

export function RecordedLessons({onPlay}: {onPlay: () => void}) {
  const [selected, setSelected] = useState(recordings[0]);
  const [opened, setOpened] = useState(false);
  const topics = [...new Set(recordings.map(item => item.topic))];
  function choose(item: typeof selected) {
    setOpened(false);
    setSelected(item);
  }

  return <section className="lesson-library p-4 sm:p-7 rounded-3xl border border-sky-200 bg-white dark:bg-slate-900 space-y-4">
    <h2 className="text-2xl font-bold">Видеотека</h2>
    <div className="lesson-selectors">
      <label>Тема<select value={selected.topic} onChange={event => choose(recordings.find(item => item.topic === event.target.value)!)}>
        {topics.map(topic => <option key={topic}>{topic}</option>)}
      </select></label>
      <label>Урок<select value={selected.source} onChange={event => choose(recordings.find(item => item.source === event.target.value)!)}>
        {recordings.filter(item => item.topic === selected.topic).map(item => <option key={item.source} value={item.source}>{item.title}</option>)}
      </select></label>
    </div>
    <h3 className="text-xl font-bold">{selected.title}</h3>
    <p>{selected.author}</p>
    {opened && selected.embed ? <div className="space-y-2">
      <iframe key={selected.embed} className="block w-full aspect-video rounded-xl bg-slate-950" src={selected.embed}
        title={selected.title} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen />
      <button onClick={() => setOpened(false)} className="underline min-h-12">Закрыть плеер</button>
    </div> : selected.embed && <button className="flex items-center gap-2 bg-blue-800 text-white px-5 py-3 rounded-xl"
      onClick={() => { onPlay(); setOpened(true); }}><PlayCircle/> Открыть плеер</button>}
    <a className="inline-flex items-center min-h-12 underline text-blue-800 dark:text-sky-300" href={selected.source} target="_blank" rel="noreferrer">Смотреть у автора в новой вкладке</a>
  </section>;
}
