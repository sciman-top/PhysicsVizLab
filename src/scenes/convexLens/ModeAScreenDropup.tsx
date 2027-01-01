import type { ScreenMaterialKind } from '../../domain/optics/presets';
import { ctrlButtonStyle, DROPUP_PANEL_STYLE } from './constants';

const SCREEN_SHORT_TRIGGER: Record<ScreenMaterialKind, string> = {
  'black-matte': '黑屏',
  'white-matte': '白屏',
  'frosted-glass': '磨砂',
};

/** Screen material selector dropup placed in Mode A bottom bar immediately before 对焦实像. */
export function ModeAScreenDropup(props: {
  screenMaterial: ScreenMaterialKind;
  screenRemoved: boolean;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onSelectScreenMaterial: (mat: ScreenMaterialKind) => void;
  onRemoveScreen: () => void;
}) {
  const { screenMaterial, screenRemoved, open, onToggle, onClose, onSelectScreenMaterial, onRemoveScreen } = props;
  return (
    <div data-menu-id="screen" style={{ position: 'relative' }}>
      <button
        type="button"
        aria-expanded={open}
        aria-pressed={!screenRemoved}
        data-testid="mode-a-screen-trigger"
        onClick={onToggle}
        style={{
          ...ctrlButtonStyle({ active: open || !screenRemoved, minHeight: 40 }),
          minWidth: 112,
          padding: '0 10px',
          fontSize: 15.5,
          whiteSpace: 'nowrap',
          touchAction: 'manipulation',
        }}
      >
        光屏：{screenRemoved ? '无' : SCREEN_SHORT_TRIGGER[screenMaterial]} ▴
      </button>
      {open && (
        <div style={{ ...DROPUP_PANEL_STYLE, minWidth: 214 }}>
          <button
            type="button"
            aria-pressed={screenRemoved}
            onClick={() => {
              onRemoveScreen();
              onClose();
            }}
            style={{
              ...ctrlButtonStyle({ active: screenRemoved, minHeight: 40, menuItem: true }),
              padding: '4px 12px',
              fontSize: 15.5,
              textAlign: 'left',
              whiteSpace: 'nowrap',
              touchAction: 'manipulation',
            }}
          >
            {screenRemoved && <span aria-hidden="true">✓ </span>}
            取下光屏（无屏）
          </button>
          {(
            [
              ['black-matte', '黑底哑光屏（高对比）'],
              ['white-matte', '白色哑光屏（真实实验）'],
              ['frosted-glass', '磨砂玻璃屏（透射）'],
            ] as const
          ).map(([mat, lbl]) => {
            const active = !screenRemoved && screenMaterial === mat;
            return (
              <button
                key={mat}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  onSelectScreenMaterial(mat);
                  onClose();
                }}
                style={{
                  ...ctrlButtonStyle({ active, minHeight: 40, menuItem: true }),
                  padding: '4px 12px',
                  fontSize: 15.5,
                  textAlign: 'left',
                  whiteSpace: 'nowrap',
                  touchAction: 'manipulation',
                }}
              >
                {active && <span aria-hidden="true">✓ </span>}
                {lbl}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
