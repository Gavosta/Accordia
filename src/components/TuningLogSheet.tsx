import React, { useState, useMemo, useEffect } from 'react';
import { TuningSessionRecord, NotationSystem } from '../types/tuner';
import { getTuningSessions, deleteTuningSession, clearAllTuningSessions, exportTuningLogsCSV } from '../utils/tuningLogStorage';
import { tunerDatabase } from '../utils/tunerDatabase';
import { SOLFEGE_MAP } from '../utils/temperaments';
import { 
  History, 
  Trash2, 
  Download, 
  TrendingUp, 
  CheckCircle, 
  AlertTriangle, 
  ShieldCheck, 
  Calendar, 
  Clock, 
  Sparkles,
  LineChart as LineChartIcon,
  ChevronDown,
  Layers
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Legend
} from 'recharts';

interface TuningLogSheetProps {
  isOpen: boolean;
  onClose: () => void;
  notation: NotationSystem;
  onSaveCurrentSession: () => void;
  canSaveCurrentSession: boolean;
}

const STRING_COLORS = [
  '#34d399', // Emerald
  '#38bdf8', // Sky
  '#fbbf24', // Amber
  '#c084fc', // Purple
  '#f472b6', // Pink
  '#fb923c', // Orange
  '#a3e635', // Lime
  '#2dd4bf'  // Teal
];

export const TuningLogSheet: React.FC<TuningLogSheetProps> = ({
  isOpen,
  onClose,
  notation,
  onSaveCurrentSession,
  canSaveCurrentSession
}) => {
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [selectedStringFilter, setSelectedStringFilter] = useState<string>('all');
  const [chartMetric, setChartMetric] = useState<'cents' | 'hz'>('cents');

  const [sessions, setSessions] = useState<TuningSessionRecord[]>([]);

  useEffect(() => {
    if (!isOpen) {
      setSessions([]);
      return;
    }
    setSessions(getTuningSessions());
    const unsubscribe = tunerDatabase.subscribe(() => {
      setSessions([...tunerDatabase.getSessions()]);
    });
    return unsubscribe;
  }, [isOpen, refreshKey]);

  // Collect distinct string names across sessions
  const distinctStrings = useMemo(() => {
    const set = new Set<string>();
    sessions.forEach(s => {
      s.strings.forEach(str => set.add(str.stringName));
    });
    return Array.from(set);
  }, [sessions]);

  // Build Chronological Data for Recharts LineChart (oldest to newest)
  const chartData = useMemo(() => {
    return [...sessions].reverse().map((sess) => {
      const d = new Date(sess.timestamp);
      const dateLabel = d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
      const timeLabel = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

      const point: Record<string, string | number> = {
        name: `${dateLabel} ${timeLabel}`,
        date: dateLabel,
        fullDate: `${dateLabel} ${timeLabel}`,
        instrument: sess.instrumentName,
        Moyenne: Number(sess.averageCentsDeviation.toFixed(1))
      };

      sess.strings.forEach(str => {
        point[str.stringName] = chartMetric === 'cents' 
          ? Number(str.centsDeviation.toFixed(1))
          : Number(str.measuredFrequency.toFixed(1));
        point[`${str.stringName}_hz`] = Number(str.measuredFrequency.toFixed(1));
        point[`${str.stringName}_cents`] = Number(str.centsDeviation.toFixed(1));
      });

      return point;
    });
  }, [sessions, chartMetric]);

  if (!isOpen) return null;

  const handleDelete = (id: string) => {
    deleteTuningSession(id);
    setRefreshKey(k => k + 1);
  };

  const handleClearAll = () => {
    if (window.confirm('Voulez-vous réinitialiser tout le journal d\'accordage ?')) {
      clearAllTuningSessions();
      setRefreshKey(k => k + 1);
    }
  };

  const handleExportCSV = () => {
    const csv = exportTuningLogsCSV();
    if (!csv) return;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `journal_accordage_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Compute stability statistics across historical sessions
  const avgDeviations = sessions.map(s => s.averageCentsDeviation);
  const globalAvgDrift = avgDeviations.length > 0 
    ? (avgDeviations.reduce((a, b) => a + b, 0) / avgDeviations.length).toFixed(1)
    : '0.0';

  // Determine trend
  let trendText = 'Stabilité optimale dans le temps';
  let trendIcon = ShieldCheck;
  let trendClass = 'text-emerald-400 bg-emerald-950/40 border-emerald-500/30';

  if (sessions.length >= 2) {
    const recent = sessions[0].averageCentsDeviation;
    const previous = sessions[1].averageCentsDeviation;
    if (recent > previous + 2) {
      trendText = 'Légère dispersion constatée sur la dernière session';
      trendIcon = AlertTriangle;
      trendClass = 'text-amber-400 bg-amber-950/40 border-amber-500/30';
    } else {
      trendText = 'Excellente tenue de l\'accord et stabilité des cordes';
      trendIcon = CheckCircle;
      trendClass = 'text-emerald-400 bg-emerald-950/40 border-emerald-500/30';
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-center items-center bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="studio-panel border-t sm:border border-neutral-800/90 rounded-t-3xl sm:rounded-3xl w-full max-w-xl lg:max-w-3xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden pb-safe">
        {/* Drag handle */}
        <div className="sm:hidden pt-3 pb-1">
          <div className="w-10 h-1 bg-neutral-700 rounded-full mx-auto" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <History className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                Journal & Stabilité Acoustique
              </h2>
              <p className="text-xs text-neutral-400">
                Suivi des fréquences et dérives temporelles de vos instruments
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {sessions.length > 0 && (
              <button
                onClick={handleExportCSV}
                className="p-2 text-neutral-400 hover:text-white rounded-xl hover:bg-neutral-800 transition-colors"
                title="Exporter en CSV"
              >
                <Download className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded-xl bg-neutral-800 text-xs font-semibold text-neutral-300 hover:text-white"
            >
              Fermer
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Stability Metric Card */}
          <div className="p-4 rounded-2xl bg-neutral-950 border border-neutral-800 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs text-neutral-400 uppercase font-mono block">
                  Indicateur de stabilité instrument
                </span>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="text-2xl font-bold font-mono text-white">
                    ±{globalAvgDrift} ¢
                  </span>
                  <span className="text-xs text-neutral-500">
                    dérive moyenne sur {sessions.length} accord{sessions.length > 1 ? 's' : ''}
                  </span>
                </div>
              </div>

              {/* Save current session action */}
              <button
                onClick={onSaveCurrentSession}
                disabled={!canSaveCurrentSession}
                className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:hover:bg-emerald-500 text-neutral-950 font-bold text-xs flex items-center gap-1.5 shadow-md shadow-emerald-500/10 min-h-[38px] transition-all"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Enregistrer l'accord actuel</span>
              </button>
            </div>

            {/* Trend status banner */}
            <div className={`p-2.5 rounded-xl border flex items-center gap-2 text-xs ${trendClass}`}>
              {React.createElement(trendIcon, { className: 'w-4 h-4 shrink-0' })}
              <span className="font-medium">{trendText}</span>
            </div>
          </div>

          {/* RECHARTS STABILITY CHART */}
          {sessions.length >= 1 && (
            <div className="p-4 rounded-2xl bg-neutral-950 border border-neutral-800 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <LineChartIcon className="w-4 h-4 text-emerald-400" />
                  <span className="text-xs font-bold text-white uppercase font-mono tracking-wider">
                    Graphique de Dérive au Fil du Temps
                  </span>
                </div>

                {/* Metric toggle: Cents vs Hz */}
                <div className="flex items-center p-0.5 bg-neutral-900 rounded-lg border border-neutral-800 text-[11px]">
                  <button
                    onClick={() => setChartMetric('cents')}
                    className={`px-2 py-0.5 rounded font-mono ${
                      chartMetric === 'cents' 
                        ? 'bg-neutral-800 text-emerald-400 font-bold' 
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    Écart (¢)
                  </button>
                  <button
                    onClick={() => setChartMetric('hz')}
                    className={`px-2 py-0.5 rounded font-mono ${
                      chartMetric === 'hz' 
                        ? 'bg-neutral-800 text-sky-400 font-bold' 
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    Fréquence (Hz)
                  </button>
                </div>
              </div>

              {/* String Filter Pills */}
              {distinctStrings.length > 1 && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
                  <button
                    onClick={() => setSelectedStringFilter('all')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all shrink-0 ${
                      selectedStringFilter === 'all'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold'
                        : 'bg-neutral-900 text-neutral-400 hover:text-neutral-200 border border-neutral-800'
                    }`}
                  >
                    Toutes les cordes
                  </button>
                  {distinctStrings.map((strName, idx) => (
                    <button
                      key={strName}
                      onClick={() => setSelectedStringFilter(strName)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all shrink-0 flex items-center gap-1.5 ${
                        selectedStringFilter === strName
                          ? 'bg-neutral-800 text-white border border-neutral-600 font-bold'
                          : 'bg-neutral-900 text-neutral-400 hover:text-neutral-200 border border-neutral-800'
                      }`}
                    >
                      <span 
                        className="w-2 h-2 rounded-full shrink-0" 
                        style={{ backgroundColor: STRING_COLORS[idx % STRING_COLORS.length] }} 
                      />
                      <span>{strName}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Chart Canvas */}
              <div className="w-full h-56 pt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={chartData}
                    margin={{ top: 10, right: 12, left: -22, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#262626" vertical={false} />
                    <XAxis
                      dataKey="date"
                      stroke="#737373"
                      fontSize={10}
                      tickLine={false}
                      axisLine={{ stroke: '#404040' }}
                    />
                    <YAxis
                      stroke="#737373"
                      fontSize={10}
                      tickLine={false}
                      axisLine={{ stroke: '#404040' }}
                      domain={chartMetric === 'cents' ? [-15, 15] : ['auto', 'auto']}
                      unit={chartMetric === 'cents' ? '¢' : 'Hz'}
                    />
                    
                    {chartMetric === 'cents' && (
                      <>
                        {/* Perfect pitch baseline */}
                        <ReferenceLine 
                          y={0} 
                          stroke="#10b981" 
                          strokeWidth={1.5} 
                          strokeDasharray="2 2"
                        />
                        {/* Tolerance boundary lines */}
                        <ReferenceLine 
                          y={3} 
                          stroke="#525252" 
                          strokeDasharray="3 3" 
                        />
                        <ReferenceLine 
                          y={-3} 
                          stroke="#525252" 
                          strokeDasharray="3 3" 
                        />
                      </>
                    )}

                    <Tooltip
                      content={({ active, payload, label }) => {
                        if (!active || !payload || !payload.length) return null;
                        const dataPoint = payload[0].payload;
                        return (
                          <div className="p-2.5 rounded-xl bg-neutral-900 border border-neutral-700 shadow-2xl text-xs space-y-1.5 font-mono">
                            <div className="font-bold text-white border-b border-neutral-800 pb-1">
                              {dataPoint.fullDate}
                            </div>
                            <div className="text-[10px] text-neutral-400">
                              {dataPoint.instrument}
                            </div>
                            <div className="space-y-1 pt-0.5">
                              {payload.map((entry: any) => {
                                const strKey = entry.dataKey;
                                const centsVal = dataPoint[`${strKey}_cents`];
                                const hzVal = dataPoint[`${strKey}_hz`];

                                return (
                                  <div key={strKey} className="flex items-center justify-between gap-3">
                                    <span style={{ color: entry.color }} className="font-semibold">
                                      {strKey} :
                                    </span>
                                    <span className="text-white font-bold">
                                      {chartMetric === 'cents' 
                                        ? `${Number(entry.value) > 0 ? '+' : ''}${entry.value} ¢` 
                                        : `${entry.value} Hz`}
                                      {chartMetric === 'cents' && hzVal && (
                                        <span className="text-neutral-500 font-normal ml-1">
                                          ({hzVal} Hz)
                                        </span>
                                      )}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      }}
                    />

                    {/* Render Strings Lines */}
                    {distinctStrings.map((strName, idx) => {
                      if (selectedStringFilter !== 'all' && selectedStringFilter !== strName) {
                        return null;
                      }

                      const color = STRING_COLORS[idx % STRING_COLORS.length];

                      return (
                        <Line
                          key={strName}
                          type="monotone"
                          dataKey={strName}
                          name={strName}
                          stroke={color}
                          strokeWidth={selectedStringFilter === strName ? 2.5 : 1.8}
                          dot={{ r: 3, fill: color, stroke: '#171717', strokeWidth: 1.5 }}
                          activeDot={{ r: 5, fill: color }}
                          connectNulls
                        />
                      );
                    })}
                  </LineChart>
                </ResponsiveContainer>
              </div>

              <div className="flex items-center justify-between text-[10px] text-neutral-500 font-mono pt-1">
                <span>Ligne verte : Accord parfait (0 ¢)</span>
                <span>Lignes grises : Seuil de tolérance (±3 ¢)</span>
              </div>
            </div>
          )}

          {/* Sessions List */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-neutral-400 uppercase tracking-wider">
                Historique des sessions ({sessions.length})
              </span>
              {sessions.length > 0 && (
                <button
                  onClick={handleClearAll}
                  className="text-xs text-neutral-500 hover:text-rose-400 transition-colors"
                >
                  Effacer tout
                </button>
              )}
            </div>

            {sessions.length === 0 ? (
              <div className="p-8 text-center rounded-2xl bg-neutral-950/60 border border-neutral-800/80">
                <History className="w-8 h-8 text-neutral-600 mx-auto mb-2" />
                <p className="text-sm font-semibold text-neutral-300">
                  Aucun accordage enregistré pour le moment
                </p>
                <p className="text-xs text-neutral-500 mt-1 max-w-xs mx-auto">
                  Accordez votre instrument sur l'accordeur, puis appuyez sur "Enregistrer l'accord actuel" pour suivre l'évolution des cordes.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {sessions.map(sess => {
                  const date = new Date(sess.timestamp);
                  const isExpanded = selectedSessionId === sess.id;

                  return (
                    <div
                      key={sess.id}
                      className="rounded-2xl border border-neutral-800 bg-neutral-950/90 overflow-hidden transition-all"
                    >
                      {/* Session Header Item */}
                      <div
                        onClick={() => setSelectedSessionId(isExpanded ? null : sess.id)}
                        className="p-3.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-neutral-900/60 transition-colors"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-neutral-100 truncate">
                              {sess.instrumentName}
                            </span>
                            <span className="text-[11px] font-mono text-neutral-400">
                              (A4: {sess.a4Frequency} Hz)
                            </span>
                          </div>

                          <div className="flex items-center gap-2 text-xs text-neutral-400 mt-1">
                            <span className="flex items-center gap-1 font-mono">
                              <Calendar className="w-3 h-3 text-neutral-500" />
                              {date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}
                            </span>
                            <span>·</span>
                            <span className="flex items-center gap-1 font-mono">
                              <Clock className="w-3 h-3 text-neutral-500" />
                              {date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                            </span>
                            <span>·</span>
                            <span className="text-neutral-500 truncate">{sess.temperamentName}</span>
                          </div>
                        </div>

                        {/* Stability tag & delete */}
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right font-mono">
                            <span className={`text-xs font-bold block ${sess.averageCentsDeviation <= 2 ? 'text-emerald-400' : 'text-amber-400'}`}>
                              ±{sess.averageCentsDeviation.toFixed(1)} ¢
                            </span>
                            <span className="text-[10px] text-neutral-500">
                              {sess.strings.length} cordes
                            </span>
                          </div>

                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDelete(sess.id);
                            }}
                            className="p-1.5 text-neutral-600 hover:text-rose-400 rounded-lg transition-colors"
                            title="Supprimer cette session"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Expanded String Frequencies Table */}
                      {isExpanded && (
                        <div className="px-3.5 pb-3.5 pt-1 border-t border-neutral-900 bg-neutral-900/30 space-y-1.5 animate-in fade-in duration-150">
                          {sess.notes && (
                            <p className="text-xs text-neutral-400 italic mb-2">
                              Note : {sess.notes}
                            </p>
                          )}

                          <div className="grid grid-cols-1 gap-1.5">
                            {sess.strings.map((str, idx) => {
                              const noteLabel = notation === 'solfege' ? SOLFEGE_MAP[str.note] : str.note;
                              const isPositive = str.centsDeviation > 0;
                              const isInTune = Math.abs(str.centsDeviation) <= 3;

                              return (
                                <div
                                  key={idx}
                                  className="flex items-center justify-between p-2 rounded-xl bg-neutral-950/80 border border-neutral-850 text-xs"
                                >
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono text-neutral-500 text-[11px]">
                                      #{idx + 1}
                                    </span>
                                    <span className="font-bold text-neutral-200">
                                      {str.stringName}
                                    </span>
                                    <span className="font-mono text-neutral-400 bg-neutral-900 px-1.5 py-0.5 rounded text-[11px]">
                                      {noteLabel}{str.octave}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-3 font-mono">
                                    <div className="text-right">
                                      <span className="text-neutral-200 block text-[11px]">
                                        {str.measuredFrequency.toFixed(1)} Hz
                                      </span>
                                      <span className="text-[10px] text-neutral-500 block">
                                        cible: {str.targetFrequency.toFixed(1)} Hz
                                      </span>
                                    </div>

                                    <span
                                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                                        isInTune
                                          ? 'bg-emerald-950/80 text-emerald-400 border border-emerald-500/30'
                                          : 'bg-amber-950/80 text-amber-400 border border-amber-500/30'
                                      }`}
                                    >
                                      {isPositive ? `+${str.centsDeviation.toFixed(1)}` : str.centsDeviation.toFixed(1)} ¢
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
