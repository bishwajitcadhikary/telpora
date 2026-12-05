import { WorkbenchReplica } from '@/components/marketing/app-replicas/workbench-replica';
import { HeroFrameSettle } from '@/components/marketing/motion-primitives';

export function HeroTriptych({ tunnelDomain = 'tlpr.cc' }: { tunnelDomain?: string }) {
    return (
        <div className="relative mx-auto mt-8 max-w-5xl">
            <HeroFrameSettle>
                <WorkbenchReplica tunnelDomain={tunnelDomain} initialTab="overview" />
            </HeroFrameSettle>
        </div>
    );
}
