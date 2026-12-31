import React from 'react';
import { Mic, Music, LayoutGrid, FileText, Radio } from 'lucide-react';

export type TabId = 'tuner' | 'chords' | 'chordChart' | 'songTabs' | 'recorder' | 'instruments' | 'journal' | 'transposition' | 'temperaments' | 'scales';

interface BottomTabBarProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  onOpenSettings: () => void;
}

export const BottomTabBar: React.FC<BottomTabBarProps> = ({
  activeTab,
  onTabChange
}) => {
  const tabs = [
    {
      id: 'tuner' as TabId,
      label: 'Accordeur',
      icon: Mic,
      color: 'text-emerald-400',
      dotColor: 'bg-emerald-400'
    },
    {
      id: 'chords' as TabId,
      label: 'Accords',
      icon: Music,
      color: 'text-sky-400',
      dotColor: 'bg-sky-400'
    },
    {
      id: 'chordChart' as TabId,
      label: 'Chart Accords',
      icon: LayoutGrid,
      color: 'text-purple-400',
      dotColor: 'bg-purple-400'
    },
    {
      id: 'songTabs' as TabId,
      label: 'Tabs & Paroles',
      icon: FileText,
      color: 'text-amber-400',
      dotColor: 'bg-amber-400'
    },
    {
      id: 'recorder' as TabId,
      label: 'Studio',
      icon: Radio,
      color: 'text-rose-400',
      dotColor: 'bg-rose-400'
    }
  ];

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-[70] bg-neutral-950/95 backdrop-blur-xl border-t border-neutral-800/80 pb-safe shadow-[0_-10px_30px_-15px_rgba(0,0,0,0.85)]">
      <div className="max-w-xl md:max-w-2xl mx-auto grid grid-cols-5 items-center h-14 sm:h-[58px] px-1">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          const Icon = tab.icon;

          return (
            <button
              key={tab.id}
              onClick={() => onTabChange(tab.id)}
              className="min-h-[44px] min-w-[44px] h-full flex flex-col items-center justify-center relative group transition-colors px-1"
              aria-label={tab.label}
            >
              {isActive && (
                <span className={`absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-b-full ${tab.dotColor}`} />
              )}
              <div className="relative">
                <Icon
                  className={`w-[19px] h-[19px] transition-transform duration-150 ${
                    isActive
                      ? `${tab.color} scale-105 stroke-[2.3]`
                      : 'text-neutral-500 group-hover:text-neutral-300 stroke-[1.8]'
                  }`}
                />
              </div>
              <span
                className={`text-[10px] sm:text-[11px] font-medium tracking-tight mt-0.5 transition-colors truncate max-w-[74px] sm:max-w-[96px] ${
                  isActive
                    ? 'text-neutral-100 font-bold'
                    : 'text-neutral-500 group-hover:text-neutral-300'
                }`}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
