import React, { useState } from 'react';
import { Layers, Loader2 } from 'lucide-react';
import { api } from '../../api/endpoints';
import type { Estimate } from '../../api/endpoints';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/estimates';
import { useModule } from '@/lib/modules';

// In an estimate's sheet (Slicing module): slices its model with OrcaSlicer, using the
// printer's settings and the spools chosen above, and shows the sliced estimate in its place.
const SliceButton: React.FC<{ estimate: Estimate; onSliced: (estimate: Estimate) => void }> = ({ estimate, onSliced }) => {
    const enabled = useModule('slicing');
    const [slicing, setSlicing] = useState(false);
    const [error, setError] = useState('');

    if (!enabled || !estimate.has_model || estimate.source === 'METADATA') return null;

    const slice = async () => {
        setSlicing(true);
        setError('');
        try {
            onSliced(await api.sliceEstimate(estimate.id));
        } catch (err) {
            setError(errorMessage(err, "Couldn't slice it. Try again."));
        } finally {
            setSlicing(false);
        }
    };

    const sliced = estimate.source === 'SLICED';
    return (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-xl bg-fill">
            <p className="flex-1 text-[13px] text-muted-foreground">
                {slicing
                    ? 'OrcaSlicer is slicing it with your printer\u2019s settings. Large models take a minute.'
                    : error || (sliced
                        ? 'Changed a spool or the printer? Slice again for its exact numbers.'
                        : 'Slice it with OrcaSlicer for exact time, filament and cost on your printer.')}
            </p>
            <Button onClick={slice} disabled={slicing} variant={sliced ? 'secondary' : 'default'} className="shrink-0">
                {slicing ? <Loader2 className="animate-spin" /> : <Layers />} {sliced ? 'Slice again' : 'Slice'}
            </Button>
        </div>
    );
};

export default SliceButton;
