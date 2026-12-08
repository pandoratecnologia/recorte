import { useMemo, useState } from 'react';
import type { Folder } from '../lib/types';
import { saveFolder } from '../lib/db';
import { useSettings } from '../lib/settings';
import { COLOR_PACKS } from '../lib/themes';
import * as Lucide from 'lucide-react';
import { Icon, Modal } from './ui';

// ~230 ícones para pastas, agrupados por assunto.
export const FOLDER_ICONS = (
  'Folder FolderHeart FolderOpen FolderStar FolderCode FolderGit2 FolderKanban Archive Box Package Inbox Bookmark BookmarkPlus Library BookOpen BookMarked Notebook NotebookPen ' +
  'StickyNote FileText Files Paperclip Pin Star Heart Sparkles Flame Zap Lightbulb Rocket Target Flag Trophy Medal Crown Gem Diamond Gift PartyPopper ' +
  'House Building Building2 Store Warehouse Factory School Hospital Church Landmark Castle Tent TreePine Trees Mountain MountainSnow Waves Sun Moon Cloud CloudRain Snowflake Umbrella Rainbow Leaf Flower Flower2 Sprout ' +
  'Plane Car Bus TrainFront Ship Sailboat Bike Footprints Map MapPin Compass Globe Earth Luggage Ticket Hotel Tent ' +
  'ChefHat UtensilsCrossed Utensils Coffee CupSoda Wine Beer Martini Pizza Sandwich Salad Soup Cake CakeSlice Cookie IceCreamCone Apple Cherry Carrot Croissant Egg Fish Beef ' +
  'ShoppingBag ShoppingCart ShoppingBasket CreditCard Wallet Banknote Coins PiggyBank Receipt Tag Tags Percent BadgeDollarSign ChartLine ChartPie TrendingUp Calculator ' +
  'Briefcase BriefcaseBusiness Laptop Monitor Smartphone Tablet Keyboard Mouse Printer Server Database Cpu HardDrive Wifi Router Code Code2 Terminal Bug GitBranch Github Braces Binary Bot BrainCircuit ' +
  'Music Music2 Music4 Headphones Mic Mic2 Radio Disc3 Guitar Piano Drum Podcast Speaker Volume2 ' +
  'Film Clapperboard Tv Camera Video Image Images Aperture Projector Popcorn Gamepad2 Joystick Dices Puzzle Shapes Palette Brush PenTool Pencil Paintbrush Scissors Ruler Shirt Glasses Watch Gem ' +
  'Dumbbell Bike Trophy Volleyball Award HeartPulse Activity Stethoscope Pill Syringe Brain Baby Dog Cat Bird Rabbit Turtle Squirrel PawPrint Bone ' +
  'GraduationCap BookA Languages Microscope FlaskConical Atom Telescope Orbit Satellite Rocket Calculator Sigma Pi ' +
  'Users User UserRound Contact MessageCircle MessagesSquare Mail Send Phone AtSign Megaphone Newspaper Rss Share2 Link Link2 Hash Quote ' +
  'Calendar CalendarDays Clock AlarmClock Hourglass Timer History Bell Key Lock Shield ShieldCheck Eye Search Filter Settings Wrench Hammer Lamp Sofa Bed Bath ' +
  'Hand ThumbsUp Smile Laugh Ghost Skull Anchor Feather Infinity Recycle Leaf Wind Flame Droplet Sunrise Sunset Clover Bolt'
)
  .split(/\s+/)
  .filter((v, i, a) => v && a.indexOf(v) === i && v in Lucide);

export function FolderEditor({ folder, onClose, onSaved }: { folder: Folder | null; onClose: () => void; onSaved?: (f: Folder) => void }) {
  const s = useSettings();
  const pack = COLOR_PACKS[s.colorPack] || COLOR_PACKS.padrao;
  const [name, setName] = useState(folder?.name || '');
  const [color, setColor] = useState(folder?.color || pack.colors[5]);
  const [icon, setIcon] = useState(folder?.icon || 'Folder');
  const [q, setQ] = useState('');
  const shown = useMemo(() => FOLDER_ICONS.filter((n) => n.toLowerCase().includes(q.toLowerCase())), [q]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const f = await saveFolder({ ...(folder || {}), name: name.trim(), color, icon });
    onSaved?.(f);
    onClose();
  };

  return (
    <Modal title={folder ? 'Editar pasta' : 'Nova pasta'} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <div className="folder-preview">
          <span style={{ background: color }}>
            <Icon name={icon} size={26} color="#fff" />
          </span>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome da pasta" aria-label="Nome da pasta" />
        </div>
        <div className="swatches" role="radiogroup" aria-label="Cor">
          {pack.colors.map((c) => (
            <button type="button" key={c} role="radio" aria-checked={c === color} aria-label={c} className={c === color ? 'on' : ''} style={{ background: c }} onClick={() => setColor(c)} />
          ))}
          <label className="swatch-custom" title="Outra cor">
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Outra cor" />
            <Icon name="Pipette" size={14} />
          </label>
        </div>
        <input className="search-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Buscar entre ${FOLDER_ICONS.length} ícones`} aria-label="Buscar ícone" />
        <div className="icon-grid" role="radiogroup" aria-label="Ícone">
          {shown.map((n) => (
            <button type="button" key={n} role="radio" aria-checked={n === icon} aria-label={n} title={n} className={n === icon ? 'on' : ''} onClick={() => setIcon(n)}>
              <Icon name={n} size={18} />
            </button>
          ))}
        </div>
        <div className="row-end">
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" disabled={!name.trim()}>
            {folder ? 'Salvar' : 'Criar pasta'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
