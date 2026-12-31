import { All, Apart, Assemble, Play, Ruler, Stop } from './Icons.jsx';

export default function Toolbar({ apart, working, canAssemble, assembling, dimsOpen, dimsRef, onApart, onWork, onAssemble, onDims, onReset }) {
  return (
    <div id="bar" className="glass" role="group" aria-label="View options">
      <button aria-pressed={apart} onClick={onApart}><Apart /><span>{apart ? 'Close it' : 'Take apart'}</span></button>
      {canAssemble && (
        <button aria-pressed={assembling} onClick={onAssemble}>{assembling ? <Stop /> : <Assemble />}<span>{assembling ? 'Stop' : 'Assemble'}</span></button>
      )}
      <button aria-pressed={working} onClick={onWork}>{working ? <Stop /> : <Play />}<span>{working ? 'Stop' : 'See it work'}</span></button>
      <button ref={dimsRef} aria-expanded={dimsOpen} onClick={onDims}><Ruler /><span>Size</span></button>
      <button onClick={onReset}><All /><span>Reset</span></button>
    </div>
  );
}
