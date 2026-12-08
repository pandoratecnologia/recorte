import { buildClip, getUser, openInApp, previewFor, readTab, saveRemote } from './lib';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'page', title: 'Salvar esta página no Recorte', contexts: ['page'] });
    chrome.contextMenus.create({ id: 'link', title: 'Salvar link no Recorte', contexts: ['link'] });
    chrome.contextMenus.create({ id: 'image', title: 'Salvar imagem no Recorte', contexts: ['image'] });
    chrome.contextMenus.create({ id: 'selection', title: 'Salvar trecho como citação', contexts: ['selection'] });
  });
});

function notify(title: string, message: string) {
  chrome.notifications.create({ type: 'basic', iconUrl: 'icons/icon-128.png', title, message, priority: 0 });
}

async function save(kind: 'page' | 'link' | 'image' | 'selection', info: Partial<chrome.contextMenus.OnClickData>, tab?: chrome.tabs.Tab) {
  const user = await getUser().catch(() => null);
  try {
    if (kind === 'selection') {
      const text = `“${(info.selectionText || '').trim()}”`;
      if (!user) return openInApp({ text, url: tab?.url, title: tab?.title });
      await saveRemote(buildClip({ note: text, type: 'quote', title: tab?.title ? `Trecho de ${tab.title}` : 'Citação', url: tab?.url || null, site: tab?.url ? new URL(tab.url).hostname.replace(/^www\./, '') : null, typeLocked: true }));
      return notify('Citação salva', (info.selectionText || '').slice(0, 120));
    }
    const url = kind === 'link' ? info.linkUrl : kind === 'image' ? info.srcUrl : tab?.url;
    if (!url || !/^https?:/.test(url)) return notify('Não dá para salvar', 'Esta página não tem um endereço público.');
    if (!user) return openInApp({ url, title: kind === 'page' ? tab?.title : undefined });
    const tabData = kind === 'page' && tab?.id ? await readTab(tab.id) : null;
    const preview = kind === 'image' ? null : await previewFor(url, tabData);
    const clip = buildClip(
      kind === 'image'
        ? { url, type: 'image', image: url, title: tab?.title ? `Imagem de ${tab.title}` : 'Imagem', site: tab?.url ? new URL(tab.url).hostname.replace(/^www\./, '') : null }
        : { url },
      preview,
    );
    await saveRemote(clip);
    notify('Salvo no Recorte', clip.title);
  } catch (err) {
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
