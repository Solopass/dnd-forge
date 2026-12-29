import { useState } from 'react';
import { BUILTIN_ICON_KEYS, defaultIconForCategory, iconLabel } from '../../engine/icon-catalog';
import { pickImage } from '../../lib/image-upload';
import { EntityIcon } from '../EntityIcon';
import { EntityImage } from '../EntityImage';
import { TextField } from './fields';

interface MediaFieldsProps {
  name: string;
  category: string;
  imageUrl: string;
  artCredit?: string;
  icon?: string;
  onChange: (patch: { imageUrl?: string; artCredit?: string; icon?: string }) => void;
}

/**
 * Shared Picture, Art Credit, and Icon picker section for all homebrew builder forms.
 * Uses `pickImage` (`avatar` = 512px for pictures, `icon` = 128px for custom icons).
 */
export function MediaFields({ name, category, imageUrl, artCredit = '', icon = '', onChange }: MediaFieldsProps) {
  const [uploadError, setUploadError] = useState<string | null>(null);
  const autoIcon = defaultIconForCategory(category);
  const iconIsUrl = Boolean(icon && !BUILTIN_ICON_KEYS.includes(icon as (typeof BUILTIN_ICON_KEYS)[number]));

  return (
    <div className="card forge-stack">
      <div className="forge-section-label">PICTURE &amp; ICON (optional)</div>

      <div className="media-fields__preview-row">
        <EntityImage
          src={imageUrl || undefined}
          icon={icon || autoIcon}
          name={name || 'Preview'}
          category={category}
          size="portrait"
        />
        <div className="media-fields__controls forge-stack">
          <TextField
            label="Picture URL or path"
            value={imageUrl}
            onChange={(next) => {
              setUploadError(null);
              onChange({ imageUrl: next });
            }}
            placeholder="./images/my-art.png or https://..."
          />
          <div className="forge-row wrap gap-2">
            <label className="btn clickable text-sm">
              Upload picture
              <input
                type="file"
                accept="image/*"
                className="is-hidden"
                onChange={(e) => {
                  setUploadError(null);
                  pickImage(
                    e.target.files?.[0],
                    'avatar',
                    (url) => onChange({ imageUrl: url }),
                    () => setUploadError('Could not read that image file.')
                  );
                  e.target.value = '';
                }}
              />
            </label>
            {imageUrl && (
              <button type="button" className="btn text-sm" onClick={() => onChange({ imageUrl: '' })}>
                Clear picture
              </button>
            )}
          </div>
        </div>
      </div>

      <TextField
        label="Art credit"
        value={artCredit}
        onChange={(next) => onChange({ artCredit: next })}
        placeholder="Art by Name, CC BY 4.0"
      />

      <div className="forge-stack">
        <div className="forge-row-between wrap gap-2">
          <span className="forge-label">Icon (shown in lists and as fallback)</span>
          <div className="forge-row wrap gap-2">
            <label className="btn clickable text-sm">
              Upload custom icon
              <input
                type="file"
                accept="image/*"
                className="is-hidden"
                onChange={(e) => {
                  setUploadError(null);
                  pickImage(
                    e.target.files?.[0],
                    'icon',
                    (url) => onChange({ icon: url }),
                    () => setUploadError('Could not read that icon file.')
                  );
                  e.target.value = '';
                }}
              />
            </label>
            {icon && (
              <button type="button" className="btn text-sm" onClick={() => onChange({ icon: '' })}>
                Reset to auto
              </button>
            )}
          </div>
        </div>

        <div className="media-fields__icon-grid" role="group" aria-label="Built-in icons">
          <button
            type="button"
            className={`media-fields__icon-btn${!icon ? ' active' : ''}`}
            title={`Auto (${iconLabel(autoIcon)})`}
            aria-label={`Auto icon (${iconLabel(autoIcon)})`}
            aria-pressed={!icon}
            onClick={() => onChange({ icon: '' })}
          >
            <EntityIcon icon={autoIcon} size={15} />
          </button>
          {BUILTIN_ICON_KEYS.map((key) => {
            const active = icon === key;
            return (
              <button
                key={key}
                type="button"
                className={`media-fields__icon-btn${active ? ' active' : ''}`}
                title={iconLabel(key)}
                aria-label={iconLabel(key)}
                aria-pressed={active}
                onClick={() => onChange({ icon: key })}
              >
                <EntityIcon icon={key} size={15} />
              </button>
            );
          })}
        </div>

        {iconIsUrl && (
          <div className="forge-row gap-2">
            <EntityImage src={undefined} icon={icon} name={name || 'Icon'} category={category} size="thumb" />
            <span className="forge-muted text-sm">Using custom icon image.</span>
          </div>
        )}
      </div>

      {uploadError && (
        <div className="builder-error" role="alert">
          {uploadError}
        </div>
      )}
    </div>
  );
}
