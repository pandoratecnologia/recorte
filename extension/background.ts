import { resolvedUrl } from '../shared/links.mjs';
import { buildClip, findExisting, getUser, openInApp, previewFor, readTab, saveRemote } from './lib';

function registerMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'link', title: 'Salvar link no Recorte', contexts: ['link'] });
    chrome.contextMenus.create({ id: 'page', title: 'Salvar esta página no Recorte', contexts: ['page'] });
    chrome.contextMenus.create({ id: 'image', title: 'Salvar imagem no Recorte', contexts: ['image'] });
    chrome.contextMenus.create({ id: 'selection', title: 'Salvar trecho como citação', contexts: ['selection'] });
  });
}

chrome.runtime.onInstalled.addListener(registerMenus);
chrome.runtime.onStartup.addListener(registerMenus);

let badgeTimer: ReturnType<typeof setTimeout> | null = null;
function flashBadge(text: string, color: string, clearAfterMs = 2600) {
  if (badgeTimer) clearTimeout(badgeTimer);
  chrome.action.setBadgeBackgroundColor({ color }).catch(() => {});
  chrome.action.setBadgeText({ text }).catch(() => {});
  if (clearAfterMs > 0) {
    badgeTimer = setTimeout(() => {
      chrome.action.setBadgeText({ text: '' }).catch(() => {});
    }, clearAfterMs);
  }
}

function notify(title: string, message: string) {
  chrome.notifications.create({ type: 'basic', iconUrl: 'icons/icon-128.png', title, message, priority: 0 });
}

async function save(kind: 'page' | 'link' | 'image' | 'selection', info: Partial<chrome.contextMenus.OnClickData>, tab?: chrome.tabs.Tab) {
  const user = await getUser().catch(() => null);
  flashBadge('…', '#123f31', 0);
  try {
    if (kind === 'selection') {
      const text = `“${(info.selectionText || '').trim()}”`;
      if (!user) {
        flashBadge('', '#123f31', 0);
        return openInApp({ text, url: tab?.url, title: tab?.title });
      }
      await saveRemote(
        buildClip({
          note: text,
          type: 'quote',
          title: tab?.title ? `Trecho de ${tab.title}` : 'Citação',
          url: tab?.url || null,
          site: tab?.url ? new URL(tab.url).hostname.replace(/^www\./, '') : null,
          typeLocked: true,
        }),
      );
      flashBadge('✓', '#17805f');
      return notify('Citação salva', (info.selectionText || '').slice(0, 120));
    }

    const url = kind === 'link' ? info.linkUrl : kind === 'image' ? info.srcUrl : tab?.url;
    if (!url || !/^https?:/.test(url)) {
      flashBadge('!', '#d92d20');
      return notify('Não dá para salvar', 'Este item não tem um link público.');
    }
    if (!user) {
      flashBadge('', '#123f31', 0);
      return openInApp({ url, title: kind === 'page' ? tab?.title : undefined });
    }

    const existing = await findExisting(url).catch(() => null);
    if (existing) {
      flashBadge('•', '#f08c00');
      return notify('Já estava no Recorte', existing.title);
    }

    const tabData = kind === 'page' && tab?.id ? await readTab(tab.id) : null;
    const preview = kind === 'image' ? null : await previewFor(url, tabData);
    // Link curto (t.co, bit.ly…): confere também o destino antes de salvar.
    const finalUrl = resolvedUrl(url, preview?.finalUrl);
    const existingFinal = finalUrl !== url ? await findExisting(finalUrl).catch(() => null) : null;
    if (existingFinal) {
      flashBadge('•', '#f08c00');
      return notify('Já estava no Recorte', existingFinal.title);
    }
    const clip = buildClip(
      kind === 'image'
        ? { url, type: 'image', image: url, title: tab?.title ? `Imagem de ${tab.title}` : 'Imagem', site: tab?.url ? new URL(tab.url).hostname.replace(/^www\./, '') : null }
        : { url: finalUrl },
      preview,
    );
    await saveRemote(clip);
    flashBadge('✓', '#17805f');
    notify('Salvo no Recorte', clip.title);
  } catch (err) {
    flashBadge('!', '#d92d20');
    notify('Erro ao salvar', (err as Error).message);
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  save(info.menuItemId as 'page' | 'link' | 'image' | 'selection', info, tab);
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'save-page') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) save('page', {}, tab);
});
