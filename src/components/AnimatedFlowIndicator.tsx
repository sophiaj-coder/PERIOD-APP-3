import type { FlowLevel } from '../shared/cycleEngine.ts';

interface AnimatedFlowIndicatorProps {
  flowLevel: FlowLevel | null;
  compact?: boolean;
  subtitle?: string;
}

const FLOW_CONFIG: Record<
  FlowLevel,
  {
    label: string;
    fillPercent: number;
    description: string;
    waveFront: string;
    waveBack: string;
    textColor: string;
  }
> = {
  spotting: {
    label: 'Spotting',
    fillPercent: 22,
    description: 'Very light, occasional trace',
    waveFront: '#F6B8C8',
    waveBack: '#FCE1E9',
    textColor: '#9E4761',
  },
  light: {
    label: 'Light flow',
    fillPercent: 42,
    description: 'Gentle, light flow day',
    waveFront: '#EE95AE',
    waveBack: '#F8C5D4',
    textColor: '#8F3954',
  },
  medium: {
    label: 'Medium flow',
    fillPercent: 66,
    description: 'Steady, moderate flow day',
    waveFront: '#E07291',
    waveBack: '#F1A6BC',
    textColor: '#FFFFFF',
  },
  heavy: {
    label: 'Heavy flow',
    fillPercent: 86,
    description: 'High flow — prioritize rest & hydration',
    waveFront: '#C84E72',
    waveBack: '#E485A1',
    textColor: '#FFFFFF',
  },
};

export function AnimatedFlowIndicator({
  flowLevel,
  compact = false,
  subtitle,
}: AnimatedFlowIndicatorProps) {
  const config = flowLevel ? FLOW_CONFIG[flowLevel] : null;
  const fillPercent = config ? config.fillPercent : 0;

  return (
    <div className="flex items-center gap-5">
      {/* Abstract rounded vessel */}
      <div
        className={`relative overflow-hidden rounded-[28px] border border-[#F1D5DF] bg-[#FFF8FA] shrink-0 ${
          compact ? 'w-20 h-28' : 'w-28 h-36'
        }`}
        role="img"
        aria-label={
          config
            ? `Abstract flow indicator showing ${config.label}`
            : 'Abstract flow indicator: Not updated yet'
        }
      >
        {/* Subtle kitty ears silhouette watermark inside glass */}
        <div
          className="absolute inset-0 pointer-events-none opacity-25 flex items-center justify-center"
          aria-hidden="true"
        >
          <svg viewBox="0 0 64 64" className="w-12 h-12 text-[#E8B4C4]" fill="currentColor">
            <path d="M18 22L21 10L29 17C31 16.5 33 16.5 35 17L43 10L46 22C49 25 51 29 51 34C51 44 42.5 52 32 52C21.5 52 13 44 13 34C13 29 15 25 18 22Z" />
          </svg>
        </div>

        {/* Liquid column */}
        <div
          className="absolute bottom-0 left-0 right-0 transition-all duration-700 ease-out"
          style={{
            height: `${fillPercent}%`,
          }}
        >
          {config && (
            <>
              {/* Back gentle wave */}
              <div className="absolute -top-3 left-0 w-[200%] h-5 animate-wave-reverse opacity-75">
                <svg
                  viewBox="0 0 200 20"
                  preserveAspectRatio="none"
                  className="w-full h-full"
                >
                  <path
                    d="M0,10 C25,0 50,20 75,10 C100,0 125,20 150,10 C175,0 190,15 200,10 L200,20 L0,20 Z"
                    fill={config.waveBack}
                  />
                </svg>
              </div>
              {/* Front gentle wave */}
              <div className="absolute -top-2.5 left-0 w-[200%] h-5 animate-wave-slow">
                <svg
                  viewBox="0 0 200 20"
                  preserveAspectRatio="none"
                  className="w-full h-full"
                >
                  <path
                    d="M0,12 C30,22 60,2 90,12 C120,22 150,2 180,12 L200,12 L200,20 L0,20 Z"
                    fill={config.waveFront}
                  />
                </svg>
              </div>
              {/* Gradient liquid body */}
              <div
                className="w-full h-full"
                style={{
                  background: `linear-gradient(180deg, ${config.waveFront} 0%, ${config.waveBack} 100%)`,
                }}
              />
            </>
          )}
        </div>

        {/* Glass highlight */}
        <div
          className="absolute top-2.5 left-2.5 bottom-2.5 w-1.5 rounded-full bg-white/55 pointer-events-none"
          aria-hidden="true"
        />
      </div>

      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-[#7A6A72]">
          Abstract flow visualization
        </p>
        <p className="mt-1 text-lg font-display font-semibold text-[#2E262B]">
          {config ? config.label : 'Not updated yet'}
        </p>
        <p className="mt-1 text-sm text-[#6E5F67] leading-relaxed">
          {subtitle ??
            (config
              ? config.description
              : 'Log your flow in today’s check-in to update this visual.')}
        </p>
      </div>
    </div>
  );
}
