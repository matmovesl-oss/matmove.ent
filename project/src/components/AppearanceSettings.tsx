import { Monitor, Moon, Sun } from 'lucide-react';
import { useAppearance, type AppearanceMode } from '@/context/AppearanceContext';

const choices: { mode: AppearanceMode; label: string; description: string; Icon: typeof Sun }[] = [
  { mode: 'light', label: 'Light', description: 'Bright and clear', Icon: Sun },
  { mode: 'dark', label: 'Dark', description: 'Comfortable at night', Icon: Moon },
  { mode: 'system', label: 'System', description: 'Follow your device', Icon: Monitor },
];

export default function AppearanceSettings() {
  const { mode, setMode } = useAppearance();

  return (
    <section className="mm-appearance-settings" aria-labelledby="mm-appearance-title">
      <div className="mm-appearance-settings-heading">
        <span className="mm-appearance-settings-icon"><Sun size={18}/></span>
        <div>
          <h2 id="mm-appearance-title">Appearance</h2>
          <p>Choose how MatMove looks on this device.</p>
        </div>
      </div>
      <div className="mm-appearance-options" role="group" aria-label="Appearance mode">
        {choices.map(({ mode: choice, label, description, Icon }) => (
          <button key={choice} type="button" data-mode={choice} aria-pressed={mode === choice}
            className={mode === choice ? 'is-selected' : ''}
            onClick={() => setMode(choice)}>
            <span className="mm-appearance-option-icon"><Icon size={19}/></span>
            <span className="mm-appearance-option-copy"><strong>{label}</strong><small>{description}</small></span>
            <span className="mm-appearance-option-check" aria-hidden="true"/>
          </button>
        ))}
      </div>
    </section>
  );
}
