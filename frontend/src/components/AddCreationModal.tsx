import React, { useState, useEffect } from 'react';
import { AlertCircle } from 'lucide-react';
import { api } from '../api/endpoints';
import type { Printer, Spool } from '../api/endpoints';
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import SheetHeader from './SheetHeader';

interface AddCreationModalProps {
    isOpen: boolean;
    onClose: () => void;
    onCreationAdded: () => void;
}

const AddCreationModal: React.FC<AddCreationModalProps> = ({ isOpen, onClose, onCreationAdded }) => {
    const [loading, setLoading] = useState(false);
    const [formError, setFormError] = useState('');
    const [fetchingData, setFetchingData] = useState(true);
    const [printers, setPrinters] = useState<Printer[]>([]);
    const [spools, setSpools] = useState<Spool[]>([]);

    const [formData, setFormData] = useState({
        print_name: '',
        filename: '',
        printer: '',
        spool: '',
        material_used_g: 20,
        duration_hours: 1,
        duration_minutes: 0,
        rating: 5,
        notes: '',
    });

    const [userEditedFilename, setUserEditedFilename] = useState(false);

    // Fetch printers and spools
    useEffect(() => {
        if (!isOpen) return;

        const loadData = async () => {
            setFetchingData(true);
            try {
                let fetchedPrinters = await api.getPrinters();
                const fetchedSpools = await api.getSpools();

                // If no printers exist, create a default one to save user friction
                if (fetchedPrinters.length === 0) {
                    try {
                        const defaultPrinter = await api.createPrinter({
                            name: 'My 3D Printer',
                            brand: 'Generic',
                            model: 'FDM Printer',
                        });
                        fetchedPrinters = [defaultPrinter];
                    } catch (err) {
                        console.error("Failed to create default printer", err);
                    }
                }

                setPrinters(fetchedPrinters);
                setSpools(fetchedSpools);

                // Auto-select first printer and spool if available
                setFormData(prev => ({
                    ...prev,
                    printer: fetchedPrinters.length > 0 ? String(fetchedPrinters[0].id) : '',
                    spool: fetchedSpools.length > 0 ? String(fetchedSpools[0].id) : '',
                }));
            } catch (err) {
                console.error("Failed to load modal dependencies", err);
            } finally {
                setFetchingData(false);
            }
        };

        loadData();
    }, [isOpen]);

    if (!isOpen) return null;

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
        const { name, value } = e.target;
        setFormData(prev => {
            const next = { ...prev, [name]: value };
            
            // Auto-update filename if user hasn't edited it manually
            if (name === 'print_name' && !userEditedFilename) {
                const safeName = value
                    .toLowerCase()
                    .replace(/[^a-z0-9\s-]/g, '')
                    .replace(/\s+/g, '_');
                next.filename = safeName ? `${safeName}.gcode` : '';
            }

            return next;
        });
    };

    const handleFilenameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setUserEditedFilename(true);
        setFormData(prev => ({ ...prev, filename: e.target.value }));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setFormError('');
        if (!formData.printer || !formData.spool) {
            setFormError("Please make sure a printer and spool are selected.");
            return;
        }

        setLoading(true);
        try {
            const durationSeconds = (Number(formData.duration_hours) * 3600) + (Number(formData.duration_minutes) * 60);
            
            const payload = {
                print_name: formData.print_name,
                filename: formData.filename || 'model.gcode',
                printer: Number(formData.printer),
                spool: Number(formData.spool),
                material_used_g: Number(formData.material_used_g),
                duration_seconds: durationSeconds,
                rating: Number(formData.rating),
                notes: formData.notes,
                status: 'success', // Creations are successful prints
            };

            await api.createPrintJob(payload);
            onCreationAdded();
            onClose();
            // Reset form
            setFormData({
                print_name: '',
                filename: '',
                printer: printers.length > 0 ? String(printers[0].id) : '',
                spool: spools.length > 0 ? String(spools[0].id) : '',
                material_used_g: 20,
                duration_hours: 1,
                duration_minutes: 0,
                rating: 5,
                notes: '',
            });
            setUserEditedFilename(false);
        } catch (error) {
            console.error("Failed to add creation", error);
            setFormError("Failed to add creation. Verify fields and try again.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open: boolean) => !open && onClose()}>
            <DialogContent showCloseButton={false} className="w-full max-w-lg sm:max-w-lg p-0 gap-0">
                <SheetHeader title={<DialogTitle render={<span />}>Log New Creation</DialogTitle>} onClose={onClose} />

                {fetchingData ? (
                    <div className="p-12 text-center text-muted-foreground">Loading printers and spools…</div>
                ) : (
                    <form onSubmit={handleSubmit} className="px-6 pt-4 pb-6 space-y-4 max-h-[80vh] overflow-y-auto">
                        {spools.length === 0 && (
                            <div className="p-4 bg-warning/10 border border-warning/25 rounded-xl flex gap-3 text-warning text-sm">
                                <AlertCircle className="flex-shrink-0 text-warning" size={18} />
                                <div>
                                    <span className="font-semibold block text-warning">No Spools in Inventory</span>
                                    You need to add at least one filament spool in the Inventory tab before you can log a print creation.
                                </div>
                            </div>
                        )}

                        <div>
                            <label className="block text-[13px] font-medium text-muted-foreground mb-1.5">Print Name</label>
                            <input
                                type="text"
                                name="print_name"
                                value={formData.print_name}
                                onChange={handleChange}
                                className="w-full field"
                                placeholder="e.g. Benchy, Chess Queen"
                                required
                            />
                        </div>

                        <div>
                            <label className="block text-[13px] font-medium text-muted-foreground mb-1.5">GCode Filename</label>
                            <input
                                type="text"
                                name="filename"
                                value={formData.filename}
                                onChange={handleFilenameChange}
                                className="w-full field font-mono"
                                placeholder="e.g. benchy.gcode"
                                required
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="block text-[13px] font-medium text-muted-foreground mb-1.5">Printer</label>
                                <select
                                    name="printer"
                                    value={formData.printer}
                                    onChange={handleChange}
                                    className="w-full field"
                                    required
                                >
                                    {printers.map(p => (
                                        <option key={p.id} value={p.id}>{p.name} ({p.brand} {p.model})</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-[13px] font-medium text-muted-foreground mb-1.5">Spool / Filament</label>
                                <select
                                    name="spool"
                                    value={formData.spool}
                                    onChange={handleChange}
                                    className="w-full field"
                                    required
                                    disabled={spools.length === 0}
                                >
                                    {spools.map(s => (
                                        <option key={s.id} value={s.id}>{s.color_name} - {s.material} ({s.brand})</option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="block text-[13px] font-medium text-muted-foreground mb-1.5">Material Used (grams)</label>
                                <input
                                    type="number"
                                    name="material_used_g"
                                    value={formData.material_used_g}
                                    onChange={handleChange}
                                    min="0.1"
                                    step="0.1"
                                    className="w-full field"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-[13px] font-medium text-muted-foreground mb-1.5">Rating</label>
                                <select
                                    name="rating"
                                    value={formData.rating}
                                    onChange={handleChange}
                                    className="w-full field"
                                    required
                                >
                                    <option value="5">⭐⭐⭐⭐⭐ (Perfect)</option>
                                    <option value="4">⭐⭐⭐⭐ (Good)</option>
                                    <option value="3">⭐⭐⭐ (Average)</option>
                                    <option value="2">⭐⭐ (Poor)</option>
                                    <option value="1">⭐ (Failed partially)</option>
                                </select>
                            </div>
                        </div>

                        <div>
                            <label className="block text-[13px] font-medium text-muted-foreground mb-1.5">Duration</label>
                            <div className="flex gap-2 items-center">
                                <input
                                    type="number"
                                    name="duration_hours"
                                    value={formData.duration_hours}
                                    onChange={handleChange}
                                    min="0"
                                    className="w-20 field text-center"
                                />
                                <span className="text-sm text-muted-foreground">hours</span>
                                <input
                                    type="number"
                                    name="duration_minutes"
                                    value={formData.duration_minutes}
                                    onChange={handleChange}
                                    min="0"
                                    max="59"
                                    className="w-20 field text-center"
                                />
                                <span className="text-sm text-muted-foreground">minutes</span>
                            </div>
                        </div>

                        <div>
                            <label className="block text-[13px] font-medium text-muted-foreground mb-1.5">Notes</label>
                            <textarea
                                name="notes"
                                value={formData.notes}
                                onChange={handleChange}
                                rows={3}
                                className="w-full field"
                                placeholder="Any details about layer heights, temps, print settings..."
                            />
                        </div>

                        {formError && (
                            <p className="text-xs text-destructive font-semibold">{formError}</p>
                        )}

                        <button
                            type="submit"
                            disabled={loading || spools.length === 0}
                            className="w-full mt-6 h-11 bg-primary hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed text-primary-foreground text-[15px] font-semibold rounded-xl flex justify-center items-center gap-2"
                        >
                            {loading ? (
                                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            ) : (
                                'Add Creation'
                            )}
                        </button>
                    </form>
                )}
            </DialogContent>
        </Dialog>
    );
};

export default AddCreationModal;
