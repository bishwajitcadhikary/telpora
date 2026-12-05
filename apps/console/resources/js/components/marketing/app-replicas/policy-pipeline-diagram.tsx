import { useState } from 'react';

import { EDGE_PIPELINE_STAGES } from '@/content/edge-pipeline';

export function PolicyPipelineDiagram() {
    const [activeStep, setActiveStep] = useState<string>('05');
    const selected = EDGE_PIPELINE_STAGES.find((stage) => stage.step === activeStep) ?? EDGE_PIPELINE_STAGES[0];

    return (
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
            <div className="border-b border-border/70 px-5 py-3.5">
                <p className="text-xs font-medium text-foreground">
                    Edge Policy Pipeline — exact evaluation order on telpora-edge
                </p>
            </div>

            <div className="grid gap-6 p-5 lg:grid-cols-12">
                <div
                    role="tablist"
                    aria-label="Edge policy stages"
                    className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:col-span-7 lg:grid-cols-1"
                >
                    {EDGE_PIPELINE_STAGES.map((stage) => {
                        const isActive = stage.step === activeStep;
                        return (
                            <button
                                key={stage.step}
                                type="button"
                                role="tab"
                                aria-selected={isActive}
                                onClick={() => setActiveStep(stage.step)}
                                className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                                    isActive
                                        ? 'border-brand-moss/45 bg-brand-accent-soft text-foreground'
                                        : 'border-transparent bg-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground'
                                }`}
                            >
                                <span className="flex items-center gap-3 text-xs font-medium">
                                    <span className="font-mono text-[11px] text-muted-foreground">{stage.step}</span>
                                    <span className={isActive ? 'text-foreground' : ''}>{stage.name}</span>
                                </span>
                                <span className="font-mono text-[11px] text-muted-foreground">{stage.rejectCode}</span>
                            </button>
                        );
                    })}
                </div>

                <div className="flex flex-col justify-between rounded-2xl border border-border/70 bg-background p-5 lg:col-span-5">
                    <div className="space-y-3">
                        <p className="font-mono text-xs text-brand-moss">Stage {selected.step} of 07</p>
                        <h3 className="text-lg font-semibold text-foreground">{selected.name}</h3>
                        <p className="text-sm leading-relaxed text-muted-foreground">{selected.detail}</p>
                    </div>

                    <div className="mt-6 space-y-2 border-t border-border/70 pt-4 font-mono text-xs">
                        <div className="flex items-center justify-between gap-3">
                            <span className="text-muted-foreground">Short-circuit</span>
                            <span className="text-foreground">{selected.rejectCode}</span>
                        </div>
                        <div className="flex flex-col gap-1">
                            <span className="text-muted-foreground">CLI configuration</span>
                            <code className="rounded-lg bg-muted/60 px-2.5 py-1.5 text-[11px] text-foreground">
                                {selected.flag}
                            </code>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
