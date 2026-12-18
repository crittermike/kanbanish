import { useId, useRef, useState } from 'react';
import { Check, Image as ImageIcon } from 'react-feather';
import BOARD_BACKGROUNDS, { BACKGROUND_CATEGORIES } from '../data/boardBackgrounds';
import { toCssUrl } from '../utils/cssUrl';

/**
 * Background picker shown in Settings when "Custom background" is on.
 * Shows a grid of background thumbnails organized by category tabs.
 *
 * @param {Object} props
 * @param {string} props.currentBackgroundId - Currently selected background ID
 * @param {Function} props.onSelectBackground - Callback when a background is selected
 */
const BackgroundPicker = ({ 
  currentBackgroundId, 
  onSelectBackground, 
  customBackgroundCss, 
  onSetCustomBackground,
  customBackgroundSize = 'cover',
  onSetCustomBackgroundSize
}) => {
  const [activeCategory, setActiveCategory] = useState('solid');
  const [customUrl, setCustomUrl] = useState('');
  const idPrefix = useId();
  const tabRefs = useRef({});
  const tabId = (categoryId) => `${idPrefix}-tab-${categoryId}`;
  const panelId = `${idPrefix}-panel`;

  // The "Custom background" toggle in Settings replaces the Default swatch
  const backgrounds = BOARD_BACKGROUNDS.filter(bg => bg.category === activeCategory && bg.id !== 'none');

  const applyCustomUrl = () => {
    const url = customUrl.trim();
    if (url) {
      onSetCustomBackground(toCssUrl(url));
      setCustomUrl('');
    }
  };

  const handleCustomUrlKeyDown = (e) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) {
      return;
    }
    e.preventDefault();
    applyCustomUrl();
  };

  const handleTabKeyDown = (e) => {
    const index = BACKGROUND_CATEGORIES.findIndex(cat => cat.id === activeCategory);
    const last = BACKGROUND_CATEGORIES.length - 1;
    let nextIndex;
    if (e.key === 'ArrowRight') {
      nextIndex = index >= last ? 0 : index + 1;
    } else if (e.key === 'ArrowLeft') {
      nextIndex = index <= 0 ? last : index - 1;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = last;
    } else {
      return;
    }
    e.preventDefault();
    const nextId = BACKGROUND_CATEGORIES[nextIndex].id;
    setActiveCategory(nextId);
    tabRefs.current[nextId]?.focus();
  };

  return (
    <div className="background-picker">
      {/* Category tabs */}
      <div className="bg-picker-categories" role="tablist" aria-label="Background categories">
        {BACKGROUND_CATEGORIES.map(cat => (
          <button
            key={cat.id}
            ref={el => { tabRefs.current[cat.id] = el; }}
            id={tabId(cat.id)}
            role="tab"
            aria-selected={activeCategory === cat.id}
            aria-controls={panelId}
            tabIndex={activeCategory === cat.id ? 0 : -1}
            className={`bg-picker-category-tab${activeCategory === cat.id ? ' bg-picker-category-tab-active' : ''}`}
            onClick={() => setActiveCategory(cat.id)}
            onKeyDown={handleTabKeyDown}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Custom URL Section or Background grid */}
      {activeCategory === 'custom' ? (
        <div className="bg-picker-custom" id={panelId} role="tabpanel" aria-labelledby={tabId(activeCategory)}>
          <div className="bg-picker-custom-input-group">
            <input
              type="url"
              className="bg-picker-custom-input"
              placeholder="Paste image URL..."
              aria-label="Custom background image URL"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              onKeyDown={handleCustomUrlKeyDown}
            />
            <button
              className="bg-picker-custom-apply btn"
              disabled={!customUrl.trim()}
              onClick={applyCustomUrl}
            >
              Apply
            </button>
          </div>

          {currentBackgroundId === 'custom' && customBackgroundCss && (
            <div className="bg-picker-size-section">
              <h5 className="bg-picker-size-title">Image sizing</h5>
              <div className="bg-picker-size-toggle">
                <button
                  className={`bg-picker-size-option ${customBackgroundSize === 'tile' ? 'selected' : ''}`}
                  aria-pressed={customBackgroundSize === 'tile'}
                  onClick={() => onSetCustomBackgroundSize('tile')}
                  title="Repeat pattern"
                >
                  Tile
                </button>
                <button
                  className={`bg-picker-size-option ${customBackgroundSize === 'cover' ? 'selected' : ''}`}
                  aria-pressed={customBackgroundSize === 'cover'}
                  onClick={() => onSetCustomBackgroundSize('cover')}
                  title="Fill, may crop"
                >
                  Cover
                </button>
                <button
                  className={`bg-picker-size-option ${customBackgroundSize === 'stretch' ? 'selected' : ''}`}
                  aria-pressed={customBackgroundSize === 'stretch'}
                  onClick={() => onSetCustomBackgroundSize('stretch')}
                  title="Fill, may warp"
                >
                  Stretch
                </button>
              </div>
            </div>
          )}

          <div className="bg-picker-custom-preview-area">
            {currentBackgroundId === 'custom' && customBackgroundCss ? (
              <div
                className="bg-picker-custom-preview-image"
                style={{
                  background: customBackgroundCss,
                  backgroundSize: customBackgroundSize === 'tile' ? 'auto' : customBackgroundSize === 'stretch' ? '100% 100%' : 'cover',
                  backgroundRepeat: customBackgroundSize === 'tile' ? 'repeat' : 'no-repeat',
                  backgroundPosition: customBackgroundSize === 'tile' ? 'top left' : 'center'
                }}
              />
            ) : (
              <div className="bg-picker-custom-preview-empty">
                <ImageIcon size={24} aria-hidden="true" />
                <span>No custom background</span>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div
          className="bg-picker-grid"
          id={panelId}
          role="tabpanel"
          aria-labelledby={tabId(activeCategory)}
        >
          {backgrounds.map(bg => {
            const isSelected = currentBackgroundId === bg.id;

            return (
              <button
                key={bg.id}
                className={`bg-picker-swatch${isSelected ? ' bg-picker-swatch-selected' : ''}`}
                onClick={() => onSelectBackground(bg.id)}
                title={bg.name}
                aria-label={`${bg.name}${isSelected ? ' (selected)' : ''}`}
                aria-pressed={isSelected}
              >
                <span
                  className="bg-picker-swatch-preview"
                  style={{ background: bg.css }}
                />

                {/* Selected check */}
                {isSelected && (
                  <span className="bg-picker-swatch-check" aria-hidden="true">
                    <Check size={12} />
                  </span>
                )}

                <span className="bg-picker-swatch-name">{bg.name}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default BackgroundPicker;
