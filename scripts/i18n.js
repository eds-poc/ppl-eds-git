/*
 * Language sites: the page language, the few interface texts the scripts add (screen-reader
 * labels such as Open menu or Close), and the language-specific shared pages (nav, footer).
 * The language is the page metadata `language` (e.g. zh-CN) when set, else it comes from the
 * page's site folder (/zh-cn/… → zh-CN, /en-uk/… → en-GB, as the source's sites), else English.
 * Each site folder has its own nav, footer and modals (/zh-cn/nav, /zh-cn/modals/login …);
 * pages outside a site folder use the default site, en-uk.
 */
import { getMetadata } from './aem.js';

// the source's language sites (folder → language tag)
export const SITES = {
  'en-uk': 'en-GB',
  'zh-cn': 'zh-CN',
  'zh-hk': 'zh-HK',
  'ja-jp': 'ja-JP',
  'pt-br': 'pt-BR',
};
export const DEFAULT_LANGUAGE = 'en';
export const DEFAULT_SITE = 'en-uk';

// texts by language tag, or by its base language (zh-HK, then zh, then en)
const TEXTS = {
  // the breadcrumb trail's name for screen readers
  breadcrumb: {
    en: 'Breadcrumb', zh: '面包屑导航', 'zh-HK': '導覽路徑', ja: 'パンくずリスト', pt: 'Trilha de navegação',
  },
  opensInNewTab: {
    en: ' (opens in a new tab)',
    zh: '（在新标签页中打开）',
    'zh-HK': '（在新分頁中開啟）',
    ja: '（新しいタブで開きます）',
    pt: ' (abre em uma nova guia)',
  },
  // header and modal controls
  back: {
    en: 'Back', zh: '返回', 'zh-HK': '返回', ja: '戻る', pt: 'Voltar',
  },
  close: {
    en: 'Close', zh: '关闭', 'zh-HK': '關閉', ja: '閉じる', pt: 'Fechar',
  },
  openMenu: {
    en: 'Open menu', zh: '打开菜单', 'zh-HK': '開啟選單', ja: 'メニューを開く', pt: 'Abrir menu',
  },
  // the leave-site popup before a link to another website (scripts/leave-site.js; the source's
  // wording in English)
  leaveSiteTitle: {
    en: 'See you again soon',
    zh: '期待与您再次相见',
    'zh-HK': '期待與您再次相見',
    ja: 'またのお越しをお待ちしております',
    pt: 'Até breve',
  },
  leaveSiteText: {
    en: 'You are about to leave Plaza Premium Lounge and will be automatically redirected to another website in a few moments. Click the button below if you change your mind and would like to return to our website.',
    zh: '您即将离开 Plaza Premium Lounge，片刻后将自动跳转至其他网站。如果您改变主意，想返回我们的网站，请点击下方按钮。',
    'zh-HK': '您即將離開 Plaza Premium Lounge，稍後將自動轉至其他網站。如您改變主意並希望返回我們的網站，請按下方按鈕。',
    ja: 'Plaza Premium Lounge のサイトを離れ、まもなく別のウェブサイトへ自動的に移動します。当サイトに戻る場合は、下のボタンをクリックしてください。',
    pt: 'Você está prestes a sair do Plaza Premium Lounge e será redirecionado automaticamente para outro site em instantes. Clique no botão abaixo se mudar de ideia e quiser voltar ao nosso site.',
  },
  leaveSiteCancel: {
    en: 'Cancel Redirect', zh: '取消跳转', 'zh-HK': '取消轉址', ja: '移動をキャンセル', pt: 'Cancelar redirecionamento',
  },
  closeMenu: {
    en: 'Close menu', zh: '关闭菜单', 'zh-HK': '關閉選單', ja: 'メニューを閉じる', pt: 'Fechar menu',
  },
  mainNav: {
    en: 'Main', zh: '主要', 'zh-HK': '主要', ja: 'メイン', pt: 'Principal',
  },
  home: {
    en: 'Home', zh: '首页', 'zh-HK': '首頁', ja: 'ホーム', pt: 'Início',
  },
  account: {
    en: '{name}, account', zh: '{name}，账户', 'zh-HK': '{name}，帳戶', ja: '{name}、アカウント', pt: '{name}, conta',
  },
  accountTitle: {
    en: 'Account', zh: '账户', 'zh-HK': '帳戶', ja: 'アカウント', pt: 'Conta',
  },
  // video links and the video popup
  watchVideo: {
    en: 'Watch Video', zh: '观看视频', 'zh-HK': '觀看影片', ja: '動画を見る', pt: 'Assistir ao vídeo',
  },
  playVideo: {
    en: 'Play video: {name}', zh: '播放视频：{name}', 'zh-HK': '播放影片：{name}', ja: '動画を再生：{name}', pt: 'Reproduzir vídeo: {name}',
  },
  video: {
    en: 'Video', zh: '视频', 'zh-HK': '影片', ja: '動画', pt: 'Vídeo',
  },
  videoUnavailable: {
    en: 'This video can’t be played here.',
    zh: '此视频无法在此播放。',
    'zh-HK': '此影片無法在此播放。',
    ja: 'この動画はここでは再生できません。',
    pt: 'Este vídeo não pode ser reproduzido aqui.',
  },
  watchOn: {
    en: 'Watch on {provider}',
    zh: '在 {provider} 上观看',
    'zh-HK': '在 {provider} 上觀看',
    ja: '{provider} で見る',
    pt: 'Assistir no {provider}',
  },
  openVideo: {
    en: 'Open the video', zh: '打开视频', 'zh-HK': '開啟影片', ja: '動画を開く', pt: 'Abrir o vídeo',
  },
  backToTop: {
    en: 'Back to top', zh: '返回顶部', 'zh-HK': '返回頂部', ja: 'ページの先頭へ戻る', pt: 'Voltar ao topo',
  },
  // lounge badges in the menu (icon name in camel case)
  railwayLounge: {
    en: 'Railway lounge', zh: '铁路贵宾室', 'zh-HK': '鐵路貴賓室', ja: '鉄道ラウンジ', pt: 'Lounge ferroviário',
  },
  airportDining: {
    en: 'Airport dining', zh: '机场餐饮', 'zh-HK': '機場餐飲', ja: '空港ダイニング', pt: 'Restaurantes do aeroporto',
  },
  // pagination of lists (scripts/pagination.js): the landmark and its buttons
  paginationLabel: {
    en: 'Pagination', zh: '分页', 'zh-HK': '分頁', ja: 'ページ送り', pt: 'Paginação',
  },
  paginationPage: {
    en: 'Page {n}', zh: '第 {n} 页', 'zh-HK': '第 {n} 頁', ja: '{n} ページ', pt: 'Página {n}',
  },
  paginationPrevious: {
    en: 'Previous page', zh: '上一页', 'zh-HK': '上一頁', ja: '前のページ', pt: 'Página anterior',
  },
  paginationNext: {
    en: 'Next page', zh: '下一页', 'zh-HK': '下一頁', ja: '次のページ', pt: 'Próxima página',
  },
  paginationStatus: {
    en: 'Page {n} of {total}', zh: '第 {n} 页，共 {total} 页', 'zh-HK': '第 {n} 頁，共 {total} 頁', ja: '{n} / {total} ページ', pt: 'Página {n} de {total}',
  },
  // offer list: the "Show me [All offers] ordered by [Latest]" filter line and the offer cards
  offerShowMe: {
    en: 'Show me', zh: '显示', 'zh-HK': '顯示', ja: '表示', pt: 'Mostrar',
  },
  offerOrderedBy: {
    en: 'ordered by', zh: '排序方式', 'zh-HK': '排序方式', ja: '並び順', pt: 'ordenadas por',
  },
  offerAll: {
    en: 'All offers', zh: '所有优惠', 'zh-HK': '所有優惠', ja: 'すべてのオファー', pt: 'Todas as ofertas',
  },
  offerLatest: {
    en: 'Latest', zh: '最新', 'zh-HK': '最新', ja: '新しい順', pt: 'Mais recentes',
  },
  offerOldest: {
    en: 'Oldest', zh: '最早', 'zh-HK': '最早', ja: '古い順', pt: 'Mais antigas',
  },
  offerLearnMore: {
    en: 'Learn more', zh: '了解更多', 'zh-HK': '了解更多', ja: '詳しく見る', pt: 'Saiba mais',
  },
  offerCount: {
    en: '{n} offers', zh: '{n} 项优惠', 'zh-HK': '{n} 項優惠', ja: '{n} 件のオファー', pt: '{n} ofertas',
  },
  offerCountOne: {
    en: '1 offer', zh: '1 项优惠', 'zh-HK': '1 項優惠', ja: '1 件のオファー', pt: '1 oferta',
  },
  offerNoMatch: {
    en: 'No offers match this selection.', zh: '没有符合所选条件的优惠。', 'zh-HK': '沒有符合所選條件的優惠。', ja: '条件に合うオファーはありません。', pt: 'Nenhuma oferta corresponde a esta seleção.',
  },
  offerEmpty: {
    en: 'There are no offers right now.', zh: '目前没有优惠。', 'zh-HK': '目前沒有優惠。', ja: '現在ご利用いただけるオファーはありません。', pt: 'Não há ofertas no momento.',
  },
  offerError: {
    en: 'We couldn’t load the offers.', zh: '无法加载优惠。', 'zh-HK': '無法載入優惠。', ja: 'オファーを読み込めませんでした。', pt: 'Não foi possível carregar as ofertas.',
  },
  // property list (city lounge listing)
  // the city pages' breadcrumb, in the source's words: "Home < Lounges in {country}"
  propertyCrumbHome: {
    en: 'Home', zh: '首页', 'zh-HK': '首頁', ja: 'ホーム', pt: 'Início',
  },
  propertyCrumbCountry: {
    en: 'Lounges in {country}', zh: '{country}机场贵宾室', 'zh-HK': '{country}機場貴賓室', ja: '{country}のラウンジ', pt: 'Salas VIP em {country}',
  },
  propertyFilters: {
    en: 'Filters', zh: '筛选', 'zh-HK': '篩選', ja: '絞り込み', pt: 'Filtros',
  },
  // the listing cards' button to the lounge's page (the source's wording, 2026-12-11)
  propertyView: {
    en: 'View', zh: '查看', 'zh-HK': '查看', ja: '表示', pt: 'Ver',
  },
  propertyAll: {
    en: 'All', zh: '全部', 'zh-HK': '全部', ja: 'すべて', pt: 'Todo',
  },
  propertyClear: {
    en: 'Clear', zh: '清除', 'zh-HK': '清除', ja: 'クリア', pt: 'Limpar',
  },
  propertyAirport: {
    en: 'Airport / Rail Station', zh: '机场 / 火车站', 'zh-HK': '機場 / 鐵路站', ja: '空港 / 駅', pt: 'Aeroporto / Estação ferroviária',
  },
  propertyService: {
    en: 'Service Type', zh: '服务类型', 'zh-HK': '服務類型', ja: 'サービスの種類', pt: 'Tipo de serviço',
  },
  propertyFeatures: {
    en: 'Features', zh: '设施', 'zh-HK': '設施', ja: '設備', pt: 'Comodidades',
  },
  propertyFrom: {
    en: 'from', zh: '起', 'zh-HK': '起', ja: '〜', pt: 'a partir de',
  },
  // (the listings' card of a lounge already in the cart, as the source's)
  propertyInCart: {
    en: 'This Lounge is already in your cart', zh: '此贵宾室已在您的购物车中', 'zh-HK': '此貴賓室已在您的購物車中', ja: 'このラウンジはすでにカートに入っています', pt: 'Este lounge já está no seu carrinho',
  },
  propertyMore: {
    en: '+{n} more', zh: '+{n} 项', 'zh-HK': '+{n} 項', ja: '他 {n} 件', pt: '+{n} mais',
  },
  propertyOtherFeatures: {
    en: 'Other Features', zh: '其他设施', 'zh-HK': '其他設施', ja: 'その他の設備', pt: 'Outras comodidades',
  },
  propertyResults: {
    en: '{n} results', zh: '{n} 个结果', 'zh-HK': '{n} 個結果', ja: '{n} 件', pt: '{n} resultados',
  },
  propertyEmpty: {
    en: 'No lounges found.', zh: '未找到贵宾室。', 'zh-HK': '找不到貴賓室。', ja: 'ラウンジが見つかりません。', pt: 'Nenhum lounge encontrado.',
  },
  propertyNoMatch: {
    en: 'No lounges match these filters.', zh: '没有符合筛选条件的贵宾室。', 'zh-HK': '沒有符合篩選條件的貴賓室。', ja: '条件に合うラウンジはありません。', pt: 'Nenhum lounge corresponde a estes filtros.',
  },
  propertyError: {
    en: 'We couldn’t load the lounges.', zh: '无法加载贵宾室。', 'zh-HK': '無法載入貴賓室。', ja: 'ラウンジを読み込めませんでした。', pt: 'Não foi possível carregar os lounges.',
  },
  propertyRetry: {
    en: 'Try again', zh: '重试', 'zh-HK': '重試', ja: '再試行', pt: 'Tentar novamente',
  },
  propertyPrevious: {
    en: 'Previous photo', zh: '上一张照片', 'zh-HK': '上一張相片', ja: '前の写真', pt: 'Foto anterior',
  },
  propertyNext: {
    en: 'Next photo', zh: '下一张照片', 'zh-HK': '下一張相片', ja: '次の写真', pt: 'Próxima foto',
  },
  // the photo gallery's controls
  galleryPhotos: {
    en: 'Photos', zh: '照片', 'zh-HK': '相片', ja: '写真', pt: 'Fotos',
  },
  galleryZoomIn: {
    en: 'Zoom in', zh: '放大', 'zh-HK': '放大', ja: '拡大', pt: 'Ampliar',
  },
  galleryZoomOut: {
    en: 'Zoom out', zh: '缩小', 'zh-HK': '縮小', ja: '縮小', pt: 'Reduzir',
  },
  gallerySlideshowPlay: {
    en: 'Play slideshow', zh: '播放幻灯片', 'zh-HK': '播放幻燈片', ja: 'スライドショーを再生', pt: 'Reproduzir apresentação',
  },
  gallerySlideshowPause: {
    en: 'Pause slideshow', zh: '暂停幻灯片', 'zh-HK': '暫停幻燈片', ja: 'スライドショーを一時停止', pt: 'Pausar apresentação',
  },
  galleryFullscreen: {
    en: 'Full screen', zh: '全屏', 'zh-HK': '全螢幕', ja: '全画面表示', pt: 'Tela cheia',
  },
  galleryFullscreenExit: {
    en: 'Exit full screen', zh: '退出全屏', 'zh-HK': '退出全螢幕', ja: '全画面表示を終了', pt: 'Sair da tela cheia',
  },
  galleryThumbs: {
    en: 'Thumbnails', zh: '缩略图', 'zh-HK': '縮圖', ja: 'サムネイル', pt: 'Miniaturas',
  },
  propertyPhoto: {
    en: 'Photo {n} of {total}', zh: '第 {n} 张，共 {total} 张', 'zh-HK': '第 {n} 張，共 {total} 張', ja: '写真 {n} / {total}', pt: 'Foto {n} de {total}',
  },
  propertyDeparture: {
    en: 'Departures Lounge', zh: '出发贵宾室', 'zh-HK': '離境貴賓室', ja: '出発ラウンジ', pt: 'Lounge de embarque',
  },
  propertyDepartureTip: {
    en: 'Located after security & immigration — you’ll need your boarding pass to enter.',
    zh: '位于安检和出境检查之后，需凭登机牌进入。',
    'zh-HK': '位於保安及出境檢查之後，須憑登機證進入。',
    ja: '保安検査・出国審査の後にあります。ご入場には搭乗券が必要です。',
    pt: 'Fica após a segurança e a imigração — você precisará do cartão de embarque para entrar.',
  },
  propertyArrival: {
    en: 'Arrivals Lounge', zh: '到达贵宾室', 'zh-HK': '抵港貴賓室', ja: '到着ラウンジ', pt: 'Lounge de desembarque',
  },
  propertyArrivalTip: {
    en: 'Located in the arrivals area.', zh: '位于到达区。', 'zh-HK': '位於抵港區。', ja: '到着エリアにあります。', pt: 'Fica na área de desembarque.',
  },
  // forms (scripts/forms.js): default field messages, each can be replaced in the authoring
  formRequired: {
    en: 'Please fill in {label}.', zh: '请填写{label}。', 'zh-HK': '請填寫{label}。', ja: '{label}を入力してください。', pt: 'Preencha {label}.',
  },
  formRequiredChoice: {
    en: 'Please select {label}.', zh: '请选择{label}。', 'zh-HK': '請選擇{label}。', ja: '{label}を選択してください。', pt: 'Selecione {label}.',
  },
  formRequiredCheck: {
    en: 'Please tick this box to continue.', zh: '请勾选此项以继续。', 'zh-HK': '請剔選此項以繼續。', ja: '続行するにはチェックを入れてください。', pt: 'Marque esta caixa para continuar.',
  },
  formEmail: {
    en: 'Please enter a valid email address.', zh: '请输入有效的电子邮箱地址。', 'zh-HK': '請輸入有效的電郵地址。', ja: '有効なメールアドレスを入力してください。', pt: 'Insira um endereço de e-mail válido.',
  },
  formMatch: {
    en: '{label} does not match.', zh: '{label}不一致。', 'zh-HK': '{label}不一致。', ja: '{label}が一致しません。', pt: '{label} não corresponde.',
  },
  formName: {
    en: 'Only alphabetic characters, apostrophes, and hyphens are allowed.',
    zh: '只能输入字母、撇号和连字符。',
    'zh-HK': '只可輸入字母、撇號及連字號。',
    ja: '使用できるのは英字、アポストロフィ、ハイフンのみです。',
    pt: 'Só são permitidas letras, apóstrofos e hífens.',
  },
  formPassword: {
    en: 'Password must contain at least 1 lower case, 1 upper case, 1 numeric and 8 to 15 length character.',
    zh: '密码须为 8 至 15 个字符，并至少包含 1 个小写字母、1 个大写字母和 1 个数字。',
    'zh-HK': '密碼須為 8 至 15 個字元，並至少包含 1 個小楷字母、1 個大楷字母及 1 個數字。',
    ja: 'パスワードは 8〜15 文字で、小文字・大文字・数字をそれぞれ 1 文字以上含めてください。',
    pt: 'A senha deve ter de 8 a 15 caracteres, com pelo menos 1 letra minúscula, 1 maiúscula e 1 número.',
  },
  formPhone: {
    en: 'Please fill in valid contact number', zh: '请填写有效的联系电话', 'zh-HK': '請填寫有效的聯絡電話', ja: '有効な電話番号を入力してください', pt: 'Preencha um número de contato válido',
  },
  formFlightNumber: {
    en: 'Flight number must be a maximum of 4 digits.', zh: '航班编号最多为 4 位数字.', 'zh-HK': '航班編號最多為 4 位數字。', ja: '便名は最大4桁である必要があります。', pt: 'O número do voo deve ter no máximo 4 dígitos.',
  },
  formUrl: {
    en: 'Please enter a valid web address.', zh: '请输入有效的网址。', 'zh-HK': '請輸入有效的網址。', ja: '有効な URL を入力してください。', pt: 'Insira um endereço web válido.',
  },
  formPostcode: {
    en: 'Please enter a valid postcode.', zh: '请输入有效的邮政编码。', 'zh-HK': '請輸入有效的郵政編碼。', ja: '有効な郵便番号を入力してください。', pt: 'Insira um código postal válido.',
  },
  formPattern: {
    en: 'Please check the format of {label}.', zh: '请检查{label}的格式。', 'zh-HK': '請檢查{label}的格式。', ja: '{label}の形式を確認してください。', pt: 'Verifique o formato de {label}.',
  },
  formMinLength: {
    en: 'Please enter at least {n} characters.', zh: '请至少输入 {n} 个字符。', 'zh-HK': '請至少輸入 {n} 個字元。', ja: '{n} 文字以上で入力してください。', pt: 'Insira pelo menos {n} caracteres.',
  },
  formMaxLength: {
    en: 'Please enter no more than {n} characters.', zh: '最多输入 {n} 个字符。', 'zh-HK': '最多輸入 {n} 個字元。', ja: '{n} 文字以内で入力してください。', pt: 'Insira no máximo {n} caracteres.',
  },
  formMin: {
    en: 'Please enter {n} or more.', zh: '请输入不小于 {n} 的值。', 'zh-HK': '請輸入不小於 {n} 的值。', ja: '{n} 以上を入力してください。', pt: 'Insira {n} ou mais.',
  },
  formMax: {
    en: 'Please enter {n} or less.', zh: '请输入不大于 {n} 的值。', 'zh-HK': '請輸入不大於 {n} 的值。', ja: '{n} 以下を入力してください。', pt: 'Insira {n} ou menos.',
  },
  formMinDate: {
    en: 'Please choose {n} or later.', zh: '请选择 {n} 或之后的日期。', 'zh-HK': '請選擇 {n} 或之後的日期。', ja: '{n} 以降の日付を選択してください。', pt: 'Escolha {n} ou depois.',
  },
  formMaxDate: {
    en: 'Please choose {n} or earlier.', zh: '请选择 {n} 或之前的日期。', 'zh-HK': '請選擇 {n} 或之前的日期。', ja: '{n} 以前の日付を選択してください。', pt: 'Escolha {n} ou antes.',
  },
  formMinAge: {
    en: 'You must be at least {n} years old.', zh: '您必须年满 {n} 岁。', 'zh-HK': '您必須年滿 {n} 歲。', ja: '{n} 歳以上である必要があります。', pt: 'Você deve ter pelo menos {n} anos.',
  },
  formSummary: {
    en: 'Please check the {n} highlighted fields.', zh: '请检查标出的 {n} 个字段。', 'zh-HK': '請檢查標示的 {n} 個欄位。', ja: '強調表示された {n} 件の項目を確認してください。', pt: 'Verifique os {n} campos destacados.',
  },
  formLoading: {
    en: 'Loading…', zh: '加载中…', 'zh-HK': '載入中…', ja: '読み込み中…', pt: 'Carregando…',
  },
  formLoadError: {
    en: 'We couldn’t load this list.', zh: '无法加载此列表。', 'zh-HK': '無法載入此清單。', ja: 'リストを読み込めませんでした。', pt: 'Não foi possível carregar esta lista.',
  },
  formRetry: {
    en: 'Try again', zh: '重试', 'zh-HK': '重試', ja: '再試行', pt: 'Tentar novamente',
  },
  formPhoneCode: {
    en: 'Country code', zh: '国家/地区代码', 'zh-HK': '國家/地區代碼', ja: '国番号', pt: 'Código do país',
  },
  formCaptcha: {
    en: 'Please confirm that you’re not a robot.', zh: '请确认您不是机器人。', 'zh-HK': '請確認您不是機械人。', ja: 'ロボットではないことを確認してください。', pt: 'Confirme que você não é um robô.',
  },
  formCaptchaLoadError: {
    en: 'The security check couldn’t load. Please try again.',
    zh: '安全验证无法加载，请重试。',
    'zh-HK': '安全驗證無法載入，請重試。',
    ja: 'セキュリティチェックを読み込めませんでした。もう一度お試しください。',
    pt: 'Não foi possível carregar a verificação de segurança. Tente novamente.',
  },
  formSubmit: {
    en: 'Submit', zh: '提交', 'zh-HK': '提交', ja: '送信', pt: 'Enviar',
  },
  // the title of the group booking's success dialog (the source's "Submission Successful!")
  formSuccessTitle: {
    en: 'Submission Successful!', zh: '提交成功！', 'zh-HK': '提交成功！', ja: '送信が完了しました', pt: 'Envio realizado com sucesso!',
  },
  // the System Alert after logging in with an inactive membership (scripts/member-status.js)
  memberAlertTitle: {
    en: 'System Alert', zh: '系统提示', 'zh-HK': '系統提示', ja: 'システムアラート', pt: 'Alerta do Sistema',
  },
  memberInactive: {
    en: 'Your membership is inactive.', zh: '您的会籍尚未激活。', 'zh-HK': '您的會籍尚未啟用。', ja: '会員資格が有効になっていません。', pt: 'Sua associação está inativa.',
  },
  memberInactiveText: {
    en: 'Please click on the verification link sent via email within 24 hours to verify your account and activate your membership.',
    zh: '请在 24 小时内点击电子邮件中的验证链接，以验证您的账户并激活会籍。',
    'zh-HK': '請於 24 小時內點擊電郵中的驗證連結，以驗證您的帳戶並啟用會籍。',
    ja: '24時間以内にメールで送信された認証リンクをクリックして、アカウントを認証し、会員資格を有効にしてください。',
    pt: 'Clique no link de verificação enviado por e-mail em até 24 horas para verificar sua conta e ativar sua associação.',
  },
  memberResend: {
    en: 'Resend verification email', zh: '重新发送验证邮件', 'zh-HK': '重新發送驗證電郵', ja: '認証メールを再送信', pt: 'Reenviar e-mail de verificação',
  },
  memberContinue: {
    en: 'Continue', zh: '继续', 'zh-HK': '繼續', ja: '続ける', pt: 'Continuar',
  },
  memberResendSent: {
    en: 'Activation link has been sent successfully.', zh: '激活链接已成功发送。', 'zh-HK': '啟用連結已成功發送。', ja: '有効化リンクを送信しました。', pt: 'O link de ativação foi enviado com sucesso.',
  },
  memberResendError: {
    en: 'We couldn’t send the activation link. Please try again.', zh: '无法发送激活链接，请重试。', 'zh-HK': '無法發送啟用連結，請重試。', ja: '有効化リンクを送信できませんでした。もう一度お試しください。', pt: 'Não foi possível enviar o link de ativação. Tente novamente.',
  },
  // the title of a form's thank-you dialog after a successful send (e.g. Contact Us)
  formThankYou: {
    en: 'Thank You!', zh: '谢谢！', 'zh-HK': '謝謝！', ja: 'ありがとうございます！', pt: 'Obrigado!',
  },
  formSending: {
    en: 'Sending…', zh: '提交中…', 'zh-HK': '提交中…', ja: '送信中…', pt: 'Enviando…',
  },
  formError: {
    en: 'Something went wrong. Please try again.', zh: '出现问题，请重试。', 'zh-HK': '出現問題，請重試。', ja: '問題が発生しました。もう一度お試しください。', pt: 'Algo deu errado. Tente novamente.',
  },
  forgotPasswordSent: {
    en: 'Email sent. Please check your mailbox.', zh: '邮件已发送，请查收您的邮箱。', 'zh-HK': '郵件已發送，請查閱您的郵箱。', ja: 'メールを送信しました。受信トレイをご確認ください。', pt: 'E-mail enviado. Verifique sua caixa de entrada.',
  },
  profileLoading: {
    en: 'Loading your profile…', zh: '正在加载您的资料…', 'zh-HK': '正在載入您的資料…', ja: 'プロフィールを読み込んでいます…', pt: 'Carregando seu perfil…',
  },
  profileLoadError: {
    en: 'We couldn’t load your profile.', zh: '无法加载您的资料。', 'zh-HK': '無法載入您的資料。', ja: 'プロフィールを読み込めませんでした。', pt: 'Não foi possível carregar seu perfil.',
  },
  profilePoints: {
    en: '{points} (valid until {date})', zh: '{points}（有效期至 {date}）', 'zh-HK': '{points}（有效期至 {date}）', ja: '{points}（{date} まで有効）', pt: '{points} (válido até {date})',
  },
  loginError: {
    en: 'Sorry, we couldn’t log you in. Please try again.', zh: '抱歉，无法登录，请重试。', 'zh-HK': '抱歉，無法登入，請重試。', ja: 'ログインできませんでした。もう一度お試しください。', pt: 'Desculpe, não foi possível entrar. Tente novamente.',
  },
  formNetworkError: {
    en: 'We couldn’t reach the server. Please check your connection and try again.',
    zh: '无法连接服务器，请检查网络后重试。',
    'zh-HK': '無法連接伺服器，請檢查網絡後重試。',
    ja: 'サーバーに接続できませんでした。接続を確認して、もう一度お試しください。',
    pt: 'Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.',
  },
  // booking widget (the homepage hero and Book Now); the wording is the source widget's
  bookingWhere: {
    en: 'Where', zh: '地点', 'zh-HK': '地點', ja: '場所', pt: 'Onde',
  },
  bookingWherePlaceholder: {
    en: 'Search for a City...', zh: '搜索城市...', 'zh-HK': '搜尋城市...', ja: '都市を検索...', pt: 'Buscar por uma Cidade...',
  },
  bookingGuests: {
    en: 'Guest', zh: '宾客', 'zh-HK': '賓客', ja: 'ゲスト', pt: 'Passageiro',
  },
  bookingSearch: {
    en: 'Search Lounges', zh: '搜索 贵宾室', 'zh-HK': '搜尋 貴賓室', ja: '検索 すべてのラウンジ', pt: 'Buscar Lounges',
  },
  bookingBookNow: {
    en: 'Book Now', zh: '立即预订', 'zh-HK': '立即預訂', ja: '今すぐ予約', pt: 'Reserve Agora',
  },
  bookingSelectAirport: {
    en: 'Please select an airport', zh: '请选择机场', 'zh-HK': '請選擇機場', ja: '空港を選択してください', pt: 'Por favor, selecione um aeroporto',
  },
  // (the source shows this one in English on every language site)
  bookingNoMatch: {
    en: 'No airports found matching "{query}"', zh: '未找到与“{query}”匹配的机场', 'zh-HK': '找不到與「{query}」相符的機場', ja: '「{query}」に一致する空港が見つかりません', pt: 'Nenhum aeroporto encontrado para "{query}"',
  },
  // the homepage hero's lounge card (the source's featured product)
  bookingProducts: {
    en: 'Available products', zh: '可预订产品', 'zh-HK': '可預訂產品', ja: '予約可能な商品', pt: 'Produtos disponíveis',
  },
  bookingProduct: {
    en: 'Product', zh: '产品', 'zh-HK': '產品', ja: '商品', pt: 'Produto',
  },
  // a lounge with online booking off (the source's wording)
  bookingUnavailable: {
    en: 'Currently Unavailable', zh: '目前无法预订', 'zh-HK': '目前無法預訂', ja: '現在ご利用いただけません', pt: 'Atualmente indisponível',
  },
  // a room service's Rooms field (Private Resting Area, PPL2 staging's label) and its note when the
  // guests don't fill the rooms (written here: staging checks it on its server)
  propertyRooms: {
    en: 'Rooms', zh: '房间数', 'zh-HK': '房間數', ja: '部屋数', pt: 'Quartos',
  },
  // a room service's guests at the rooms' limit, on + (PPL2 staging's English; the others written
  // here)
  propertyMaxGuests: {
    en: 'Max total person number for selected service and product is {n}',
    zh: '所选服务及产品的总人数上限为 {n}',
    'zh-HK': '所選服務及產品的總人數上限為 {n}',
    ja: '選択したサービスと商品の合計人数の上限は {n} 名です',
    pt: 'O número máximo total de pessoas para o serviço e o produto selecionados é {n}',
  },
  propertyRoomsGuests: {
    en: 'Please choose at least {n} guest(s) for {rooms} room(s).',
    zh: '{rooms} 间房间至少需要选择 {n} 位宾客。',
    'zh-HK': '{rooms} 間房間至少需要選擇 {n} 位賓客。',
    ja: '{rooms} 部屋の場合、ゲストを {n} 名以上選択してください。',
    pt: 'Escolha pelo menos {n} hóspede(s) para {rooms} quarto(s).',
  },
  // a product that's nearly full (the source's English; the other languages are translations)
  bookingFillingUp: {
    en: 'Filling Up', zh: '即将满额', 'zh-HK': '即將滿額', ja: '残りわずか', pt: 'Quase lotado',
  },
  bookingFeaturesMore: {
    en: '+ {n} MORE', zh: '+ 还有 {n} 项', 'zh-HK': '+ 還有 {n} 項', ja: '+ 他 {n}', pt: '+ {n} MAIS',
  },
  bookingOtherFeatures: {
    en: 'Other Features', zh: '其他特色', 'zh-HK': '其他特色', ja: 'その他の特徴', pt: 'Outras comodidades',
  },
  bookingMoreAt: {
    en: 'More at {place}', zh: '查看更多在{place}', 'zh-HK': '查看更多在{place}', ja: 'もっと見る（{place}）', pt: 'Mais em {place}',
  },
  bookingMoreProperties: {
    en: 'View more properties in {place}', zh: '在{place}查看更多休息室', 'zh-HK': '在{place}查看更多貴賓室', ja: '{place}の施設をもっと見る', pt: 'Ver mais propriedades em {place}',
  },
  // (the source's English; the other languages follow its "View more properties" wording)
  bookingAllProperties: {
    en: 'View all properties in {place}', zh: '在{place}查看所有休息室', 'zh-HK': '在{place}查看所有貴賓室', ja: '{place}のすべての施設を見る', pt: 'Ver todas as propriedades em {place}',
  },
  bookingLocationsError: {
    en: 'We couldn’t load the airports.', zh: '无法加载机场列表。', 'zh-HK': '無法載入機場列表。', ja: '空港を読み込めませんでした。', pt: 'Não foi possível carregar os aeroportos.',
  },
  // property detail (one lounge); the wording is the source detail pages' in each language
  propertyLounges: {
    en: 'Lounges', zh: '贵宾室', 'zh-HK': '貴賓室', ja: 'すべてのラウンジ', pt: 'Lounges',
  },
  propertyLoungeIn: {
    en: 'Lounge in {city}', zh: '{city}机场贵宾室', 'zh-HK': '{city}機場貴賓室', ja: '{city}のラウンジ', pt: 'Sala VIP em {city}',
  },
  propertyBookVisit: {
    en: 'Book your visit', zh: '预订您的行程', 'zh-HK': '預訂您的行程', ja: '予約する', pt: 'Reserve sua visita',
  },
  propertyBookVisitButton: {
    en: 'Book Your Visit', zh: '预订您的行程', 'zh-HK': '預訂您的行程', ja: '予約する', pt: 'Reserve sua visita',
  },
  propertyDate: {
    en: 'Date', zh: '日期', 'zh-HK': '日期', ja: '日付', pt: 'Data',
  },
  // the date's calendar: the previous and next month (as the source's)
  propertyCalendarPrev: {
    en: 'Prev', zh: '上月', 'zh-HK': '上月', ja: '前', pt: 'Anterior',
  },
  propertyCalendarNext: {
    en: 'Next', zh: '下月', 'zh-HK': '下月', ja: '次', pt: 'Seguinte',
  },
  propertyTime: {
    en: 'Time', zh: '时间', 'zh-HK': '時間', ja: '時間', pt: 'Hora',
  },
  propertyHours: {
    en: 'hrs', zh: 'hrs', 'zh-HK': 'hrs', ja: 'hrs', pt: 'hrs',
  },
  propertyAdults: {
    en: 'Adult(s)', zh: '成人', 'zh-HK': '成人', ja: '大人', pt: 'Adulto(s)',
  },
  propertyChildren: {
    en: 'Child(ren)', zh: '儿童', 'zh-HK': '兒童', ja: '子供', pt: 'Criança(s)',
  },
  propertyChildNote: {
    en: 'Complimentary for under 2 years old', zh: '2 岁以下免费', 'zh-HK': '2 歲以下免費', ja: '2歳未満は無料', pt: 'Gratuito para menores de 2 anos',
  },
  propertyFewer: {
    en: 'Fewer {group}', zh: '减少{group}', 'zh-HK': '減少{group}', ja: '{group}を減らす', pt: 'Menos {group}',
  },
  propertyMoreOf: {
    en: 'More {group}', zh: '增加{group}', 'zh-HK': '增加{group}', ja: '{group}を増やす', pt: 'Mais {group}',
  },
  propertyServices: {
    en: 'Services', zh: '服务', 'zh-HK': '服務', ja: 'サービス', pt: 'Serviços',
  },
  propertyServiceDetails: {
    en: 'Service Details', zh: '服务详情', 'zh-HK': '服務詳情', ja: 'サービス詳細', pt: 'Detalhes do Serviço',
  },
  propertyPromo: {
    en: 'Promo Code', zh: '促销代码', 'zh-HK': '促銷代碼', ja: 'プロモーションコード', pt: 'Código Promocional',
  },
  propertyPromoPlaceholder: {
    en: 'Enter Code', zh: '输入代码', 'zh-HK': '輸入代碼', ja: 'コードを入力', pt: 'Digite o Código',
  },
  propertyGetPrice: {
    en: 'Get Price', zh: '获取价格', 'zh-HK': '獲取價格', ja: '料金を確認', pt: 'Obter Preço',
  },
  propertyNoServices: {
    en: 'Online booking isn’t available for this lounge.', zh: '此贵宾室暂不提供网上预订。', 'zh-HK': '此貴賓室暫不提供網上預訂。', ja: 'このラウンジはオンライン予約をご利用いただけません。', pt: 'A reserva online não está disponível para este lounge.',
  },
  propertyLoading: {
    en: 'Loading…', zh: '加载中…', 'zh-HK': '載入中…', ja: '読み込み中…', pt: 'Carregando…',
  },
  propertySubtotal: {
    en: 'Subtotal', zh: '小计', 'zh-HK': '小計', ja: '小計', pt: 'Subtotal',
  },
  propertyReserveNow: {
    en: 'Reserve Now', zh: '立即预约', 'zh-HK': '立即預約', ja: '今すぐ予約', pt: 'Reserve Agora',
  },
  propertyPriceUnavailable: {
    en: 'This option isn’t available at the selected time.', zh: '所选时间无法提供此选项。', 'zh-HK': '所選時間無法提供此選項。', ja: '選択した時間にはこのオプションをご利用いただけません。', pt: 'Esta opção não está disponível no horário selecionado.',
  },
  propertyPromoRejected: {
    en: 'This promo code isn’t valid.', zh: '此促销代码无效。', 'zh-HK': '此促銷代碼無效。', ja: 'このプロモーションコードは無効です。', pt: 'Este código promocional não é válido.',
  },
  propertyPriceError: {
    en: 'We couldn’t get the price. Please try again.', zh: '无法获取价格，请重试。', 'zh-HK': '無法獲取價格，請重試。', ja: '料金を取得できませんでした。もう一度お試しください。', pt: 'Não foi possível obter o preço. Tente novamente.',
  },
  propertyServicesError: {
    en: 'We couldn’t load the services.', zh: '无法加载服务。', 'zh-HK': '無法載入服務。', ja: 'サービスを読み込めませんでした。', pt: 'Não foi possível carregar os serviços.',
  },
  // the quick buy passes (the source's wording in English)
  quickBuyBestFor: {
    en: 'Best for', zh: '适合', 'zh-HK': '適合', ja: 'おすすめ', pt: 'Ideal para',
  },
  quickBuyPerVisit: {
    en: '/Visit', zh: '/次', 'zh-HK': '/次', ja: '/回', pt: '/Visita',
  },
  quickBuyLearnMore: {
    en: 'Learn more', zh: '了解更多', 'zh-HK': '了解更多', ja: '詳細を見る', pt: 'Saiba mais',
  },
  quickBuyAddToCart: {
    en: 'Add to Cart', zh: '加入购物车', 'zh-HK': '加入購物車', ja: 'カートに入れる', pt: 'Adicionar ao Carrinho',
  },
  // (a pass's Add to Cart once it's in the cart: the source's pass pop-up's wording)
  quickBuyAddMore: {
    en: 'Add More', zh: '新增更多', 'zh-HK': '新增更多', ja: 'さらに追加', pt: 'Adicionar Mais',
  },
  quickBuyLocation: {
    en: '{location} Plaza Premium Lounge', zh: '{location} 环亚机场贵宾室', 'zh-HK': '{location} 環亞機場貴賓室', ja: '{location} プラザプレミアムラウンジ', pt: '{location} Plaza Premium Lounge',
  },
  quickBuyError: {
    en: 'We couldn’t load the passes.', zh: '无法加载贵宾室通行证。', 'zh-HK': '無法載入貴賓室通行證。', ja: 'パスを読み込めませんでした。', pt: 'Não foi possível carregar os passes.',
  },
  // the cart (the source's mini cart and its dialogs, in each language; the source shows
  // "時間:" on its zh-cn site, a slip written here as 时间)
  cartTitle: {
    en: 'Cart', zh: '购物车', 'zh-HK': '購物車', ja: 'カート', pt: 'Carrinho',
  },
  cartDate: {
    en: 'Date:', zh: '日期:', 'zh-HK': '日期:', ja: '日付:', pt: 'Data:',
  },
  cartTime: {
    en: 'Time:', zh: '时间:', 'zh-HK': '時間:', ja: '時間:', pt: 'Hora:',
  },
  cartHours: {
    en: 'hrs', zh: 'hrs', 'zh-HK': 'hrs', ja: 'hrs', pt: 'hrs',
  },
  cartGuests: {
    en: 'Guests:', zh: '宾客:', 'zh-HK': '賓客:', ja: 'ゲスト:', pt: 'Passageiros:',
  },
  cartServices: {
    en: 'Services:', zh: '服务:', 'zh-HK': '服務:', ja: 'サービス:', pt: 'Serviços:',
  },
  // (a pass's line)
  // a pass line's intent pill (the source's: "For me" in every language)
  cartPassForMe: {
    en: 'For me', zh: 'For me', 'zh-HK': 'For me', ja: 'For me', pt: 'For me',
  },
  // the checkout summary's Departures / Arrivals badge and its tip (the source's texts)
  cartBadgeDeparture: {
    en: 'Departures Lounge', zh: '出境贵宾室', 'zh-HK': '離境貴賓室', ja: '出発ラウンジ', pt: 'Sala de Partidas',
  },
  cartBadgeDepartureTip: {
    en: 'Located after security & immigration — you’ll need your boarding pass to enter.',
    zh: '位于安检及出境检查之后,需出示登机牌方可进入。',
    'zh-HK': '位於安檢及離境檢查之後,需出示登機證方可進入。',
    ja: '保安検査およびイミグレーション通過後にご利用いただけます。ご利用には搭乗券が必要です。',
    pt: 'Localizada após o controlo de segurança e imigração — é necessário apresentar o cartão de embarque para entrar.',
  },
  cartBadgeArrival: {
    en: 'Arrivals Lounge', zh: '入境贵宾室', 'zh-HK': '入境貴賓室', ja: '到着ラウンジ', pt: 'Sala de Chegadas',
  },
  cartBadgeArrivalTip: {
    en: 'Located after you land and clear immigration — open to everyone, no boarding pass needed.',
    zh: '完成入境检查后即可使用,无需登机牌,欢迎所有旅客使用。',
    'zh-HK': '完成入境檢查後即可使用,毋須登機證,歡迎所有旅客使用。',
    ja: '入国審査通過後にご利用いただけます。どなたでもご利用可能で、搭乗券は不要です。',
    pt: 'Localizada após o desembarque e controlo de imigração — aberta a todos os passageiros, sem necessidade de cartão de embarque.',
  },
  cartQuantity: {
    en: 'Quantity:', zh: '数量:', 'zh-HK': '數量:', ja: '数量:', pt: 'Quantidade:',
  },
  cartServiceTotal: {
    en: 'Service Total', zh: '服务总额', 'zh-HK': '服務總額', ja: 'サービス合計', pt: 'Total do Serviço',
  },
  cartTotal: {
    en: 'Total', zh: '总额', 'zh-HK': '總額', ja: '合計', pt: 'Total',
  },
  cartTotalNote: {
    en: '(Includes applicable taxes and fees)', zh: '(包含相关税项及费用)', 'zh-HK': '(包含相關稅項及費用)', ja: '(税込、手数料込)', pt: '(Inclui taxas e impostos aplicáveis)',
  },
  cartCheckout: {
    en: 'Check Out', zh: '结账', 'zh-HK': '結帳', ja: 'チェックアウト', pt: 'Finalizar Compra',
  },
  cartEdit: {
    en: 'Edit', zh: '编辑', 'zh-HK': '編輯', ja: '編集', pt: 'Editar',
  },
  cartRemoveFromCart: {
    en: 'Remove From Cart', zh: '从购物车移除', 'zh-HK': '從購物車移除', ja: 'カートから削除', pt: 'Remover do Carrinho',
  },
  // (the cart line's ⊗, for screen readers)
  cartRemoveItem: {
    en: 'Remove {name}', zh: '移除{name}', 'zh-HK': '移除{name}', ja: '{name}を削除', pt: 'Remover {name}',
  },
  // (the header's cart, for screen readers)
  cartItemCount: {
    en: '{count} item(s)', zh: '{count} 件商品', 'zh-HK': '{count} 件商品', ja: '{count} 点', pt: '{count} item(ns)',
  },
  cartCheckoutFirstTitle: {
    en: 'Checkout Cart', zh: '结账购物车', 'zh-HK': '結帳購物車', ja: 'カートをチェックアウト', pt: 'Carrinho de Checkout',
  },
  cartCheckoutFirst: {
    en: 'Please proceed to checkout before adding new item into cart.',
    zh: '在将新项目加入购物车之前，请先进行结账。',
    'zh-HK': '在將新項目加入購物車之前，請先進行結帳。',
    ja: '新しい商品をカートに追加する前に、チェックアウトに進んでください。',
    pt: 'Por favor, prossiga para o checkout antes de adicionar um novo item ao carrinho.',
  },
  cartViewCart: {
    en: 'View Cart', zh: '查看购物车', 'zh-HK': '查看購物車', ja: 'カートを確認', pt: 'Ver Carrinho',
  },
  cartRemoveConfirm: {
    en: 'Would you like to remove this order from the shopping cart?',
    zh: '您想从购物车中移除此订单吗？',
    'zh-HK': '您想從購物車中移除此訂單嗎？',
    ja: 'この注文をカートから削除しますか？',
    pt: 'Deseja remover este pedido do carrinho de compras?',
  },
  cartCancel: {
    en: 'Cancel', zh: '取消', 'zh-HK': '取消', ja: 'キャンセル', pt: 'Cancelar',
  },
  cartYes: {
    en: 'Yes', zh: '是', 'zh-HK': '是', ja: 'はい', pt: 'Sim',
  },
  cartAddFailed: {
    en: 'Unable to add to cart.', zh: '无法加入购物车。', 'zh-HK': '無法加入購物車。', ja: 'カートに追加できませんでした。', pt: 'Não foi possível adicionar ao carrinho.',
  },
  // the mini cart's promo code (the source's texts; its apply button's label is English on every
  // site, and its failure without an answer is "Error")
  cartPromoCode: {
    en: 'Promo Code', zh: '促销代码', 'zh-HK': '促銷代碼', ja: 'プロモーションコード', pt: 'Código Promocional',
  },
  cartPromoPlaceholder: {
    en: 'Enter Code', zh: '输入代码', 'zh-HK': '輸入代碼', ja: 'コードを入力', pt: 'Digite o Código',
  },
  cartPromoApply: {
    en: 'Apply promo code', zh: 'Apply promo code', 'zh-HK': 'Apply promo code', ja: 'Apply promo code', pt: 'Apply promo code',
  },
  // (written here: the source shows no remove button's label)
  cartPromoRemove: {
    en: 'Remove promo code', zh: '删除促销代码', 'zh-HK': '刪除促銷代碼', ja: 'プロモーションコードを削除', pt: 'Excluir código promocional',
  },
  cartPromoEmpty: {
    en: 'Please enter promo code.', zh: '请输入促销代码。', 'zh-HK': '請輸入促銷代碼。', ja: 'プロモーションコードを入力してください。', pt: 'Por favor, insira o código promocional.',
  },
  cartPromoInvalid: {
    en: 'No record found for the provided promotional code.', zh: '找不到所提供优惠码的记录。', 'zh-HK': '找不到所提供優惠碼的記錄。', ja: '提供されたプロモーションコードの記録が見つかりません。', pt: 'Nenhum registro encontrado para o código promocional fornecido.',
  },
  // the booking system's refusal of a code no line of the cart can take (BKNG043; translated here)
  cartPromoNotEligible: {
    en: 'No item in the cart is eligible for the applied promo code.', zh: '购物车中没有适用于此优惠码的商品。', 'zh-HK': '購物車中沒有適用於此優惠碼的商品。', ja: 'カート内にこのプロモーションコードの対象となる商品がありません。', pt: 'Nenhum item do carrinho é elegível para o código promocional aplicado.',
  },
  cartPromoFailed: {
    en: 'Error', zh: 'Error', 'zh-HK': 'Error', ja: 'Error', pt: 'Error',
  },
  // the promo code's discount row (written here: no valid code to see the source's)
  cartPromoDiscount: {
    en: 'Promo Code ({code}):', zh: '促销代码（{code}）:', 'zh-HK': '促銷代碼（{code}）:', ja: 'プロモーションコード（{code}）:', pt: 'Código Promocional ({code}):',
  },
  // the source's "Delete Promo Code" confirmation
  cartPromoRemoveTitle: {
    en: 'Confirmation', zh: '确认', 'zh-HK': '確認', ja: '確認', pt: 'Confirmação',
  },
  cartPromoRemoveConfirm: {
    en: 'Are you sure. Do you want to Delete Promo Code?', zh: '您确定要删除促销代码吗？', 'zh-HK': '您確定要刪除優惠嗎？', ja: 'プロモーションコードを削除してもよろしいですか？', pt: 'Tem certeza? Deseja excluir o código promocional?',
  },
  cartConfirm: {
    en: 'Confirm', zh: '确认', 'zh-HK': '確認', ja: '確認', pt: 'Confirmar',
  },
  // a lounge's add-ons (the source's View more options; waiting for the add-ons API)
  cartViewMoreOptions: {
    en: 'View more options', zh: '查看更多选项', 'zh-HK': '查看更多選項', ja: 'その他のオプションを見る', pt: 'Ver mais opções',
  },
  cartAdditionalServices: {
    en: 'Additional Services:', zh: '额外服务:', 'zh-HK': '額外服務:', ja: '追加サービス:', pt: 'Serviços Adicionais:',
  },
  // a pass that wasn't added (the source's pass page: "Notice", its default message)
  cartNotice: {
    en: 'Notice', zh: '须知', 'zh-HK': '須知', ja: 'お知らせ', pt: 'Aviso',
  },
  cartPassAddFailed: {
    en: 'An error occurred. Please try again later.', zh: '发生错误，请稍后再试。', 'zh-HK': '發生錯誤，請稍後再試。', ja: 'エラーが発生しました。しばらくしてからもう一度お試しください。', pt: 'Ocorreu um erro. Tente novamente mais tarde.',
  },
  // (the source's alert, English on every site)
  cartRemoveFailed: {
    en: 'Unable to remove from cart.', zh: '无法从购物车移除。', 'zh-HK': '無法從購物車移除。', ja: 'カートから削除できませんでした。', pt: 'Não foi possível remover do carrinho.',
  },
  // the pass finder (the source's wording in English)
  passFinderSearch: {
    en: 'Search by pass name or location', zh: '按通行证名称或地点搜索', 'zh-HK': '按通行證名稱或地點搜尋', ja: 'パス名または場所で検索', pt: 'Pesquise por nome do passe ou local',
  },
  passFinderRegion: {
    en: 'Region', zh: '地区', 'zh-HK': '地區', ja: '地域', pt: 'Região',
  },
  passFinderAll: {
    en: 'All', zh: '全部', 'zh-HK': '全部', ja: 'すべて', pt: 'Todos',
  },
  passFinderMultiCities: {
    en: 'Multi Cities', zh: '多城市', 'zh-HK': '多城市', ja: '複数都市', pt: 'Várias cidades',
  },
  passFinderClearSearch: {
    en: 'Clear search', zh: '清除搜索', 'zh-HK': '清除搜尋', ja: '検索をクリア', pt: 'Limpar pesquisa',
  },
  passFinderSearchLocation: {
    en: 'Search location', zh: '搜索地点', 'zh-HK': '搜尋地點', ja: '場所を検索', pt: 'Pesquisar local',
  },
  passFinderFound: {
    en: '{count} passes found', zh: '找到 {count} 个通行证', 'zh-HK': '找到 {count} 個通行證', ja: '{count} 件のパス', pt: '{count} passes encontrados',
  },
  passFinderFoundOne: {
    en: '1 pass found', zh: '找到 1 个通行证', 'zh-HK': '找到 1 個通行證', ja: '1 件のパス', pt: '1 passe encontrado',
  },
  passFinderSortBy: {
    en: 'Sort by', zh: '排序方式', 'zh-HK': '排序方式', ja: '並べ替え', pt: 'Ordenar por',
  },
  passFinderSortRecommended: {
    en: 'Recommended', zh: '推荐', 'zh-HK': '推薦', ja: 'おすすめ', pt: 'Recomendados',
  },
  passFinderSortPriceUp: {
    en: 'Price: Low to High', zh: '价格：从低到高', 'zh-HK': '價格：由低至高', ja: '価格：安い順', pt: 'Preço: menor para maior',
  },
  passFinderSortPriceDown: {
    en: 'Price: High to Low', zh: '价格：从高到低', 'zh-HK': '價格：由高至低', ja: '価格：高い順', pt: 'Preço: maior para menor',
  },
  passFinderBestValue: {
    en: 'Best Value', zh: '最超值', 'zh-HK': '最超值', ja: 'ベストバリュー', pt: 'Melhor valor',
  },
  passFinderMore: {
    en: '+{count} more', zh: '+{count} 个', 'zh-HK': '+{count} 個', ja: '+{count} 件', pt: '+{count} mais',
  },
  passFinderOneEach: {
    en: 'One visit each at {places}', zh: '{places} 各一次', 'zh-HK': '{places} 各一次', ja: '{places} で各1回', pt: 'Uma visita em cada: {places}',
  },
  passFinderAcross: {
    en: 'Access lounges across {places}', zh: '可使用 {places} 的贵宾室', 'zh-HK': '可使用 {places} 的貴賓室', ja: '{places} のラウンジを利用可能', pt: 'Acesso a lounges em {places}',
  },
  passFinderAnd: {
    en: '{list} and {last}', zh: '{list} 和 {last}', 'zh-HK': '{list} 和 {last}', ja: '{list} と {last}', pt: '{list} e {last}',
  },
  passFinderMoreRegions: {
    en: '{count} more regions', zh: '另外 {count} 个地区', 'zh-HK': '另外 {count} 個地區', ja: 'ほか {count} 地域', pt: 'mais {count} regiões',
  },
  passFinderMoreRegion: {
    en: '1 more region', zh: '另外 1 个地区', 'zh-HK': '另外 1 個地區', ja: 'ほか 1 地域', pt: 'mais 1 região',
  },
  passFinderEmpty: {
    en: 'No passes found', zh: '未找到通行证', 'zh-HK': '未找到通行證', ja: 'パスが見つかりません', pt: 'Nenhum passe encontrado',
  },
  passFinderEmptyHint: {
    en: 'Try a different search term or region.', zh: '请尝试其他搜索词或地区。', 'zh-HK': '請嘗試其他搜尋字詞或地區。', ja: '別のキーワードまたは地域でお試しください。', pt: 'Tente outro termo de pesquisa ou região.',
  },
  passFinderPages: {
    en: 'Pages', zh: '页码', 'zh-HK': '頁碼', ja: 'ページ', pt: 'Páginas',
  },
  passFinderPrevious: {
    en: 'Previous page', zh: '上一页', 'zh-HK': '上一頁', ja: '前のページ', pt: 'Página anterior',
  },
  passFinderNextPage: {
    en: 'Next page', zh: '下一页', 'zh-HK': '下一頁', ja: '次のページ', pt: 'Próxima página',
  },
  passFinderPage: {
    en: 'Page {n}', zh: '第 {n} 页', 'zh-HK': '第 {n} 頁', ja: '{n} ページ', pt: 'Página {n}',
  },
  propertyPanelLounge: {
    en: 'The Lounge', zh: '贵宾室', 'zh-HK': '貴賓室', ja: 'ラウンジ', pt: 'O Lounge',
  },
  propertyPanelFeatures: {
    en: 'Lounge Features', zh: '贵宾室特色', 'zh-HK': '貴賓室特色', ja: 'ラウンジの特徴', pt: 'Comodidades de lounge',
  },
  propertyPanelServices: {
    en: 'Available Services', zh: '服务', 'zh-HK': '服務', ja: '利用可能なサービス', pt: 'Serviços Disponíveis',
  },
  propertyPanelDetails: {
    en: 'Details', zh: '详情', 'zh-HK': '詳情', ja: '詳細', pt: 'Detalhes',
  },
  // the Note / Important Information panel's title (en, zh-HK and ja as the source's)
  propertyPanelNote: {
    en: 'Note / Important Information',
    zh: '注意 / 重要信息',
    'zh-HK': '注意 / 重要資訊',
    ja: '注意 / 重要なお知らせ',
    pt: 'Observação / Informações importantes',
  },
  propertyLocation: {
    en: 'Location', zh: '位置', 'zh-HK': '位置', ja: '場所', pt: 'Localização',
  },
  propertyContact: {
    en: 'Contact', zh: '联络', 'zh-HK': '聯絡', ja: '連絡先', pt: 'Contato',
  },
  // the Details panel's factsheet link (the source's wording)
  propertyFactsheet: {
    en: 'FACTSHEET', zh: '贵宾室简介', 'zh-HK': '貴賓室簡介', ja: 'ファクトシート', pt: 'FOLHETO INFORMATIVO',
  },
  propertyPhone: {
    en: 'Phone', zh: '电话', 'zh-HK': '電話', ja: '電話番号', pt: 'Telefone',
  },
  propertyPriceFrom: {
    en: 'from', zh: '自', 'zh-HK': '自', ja: 'から', pt: 'de',
  },
  propertyNotFound: {
    en: 'This lounge isn’t available.', zh: '此贵宾室暂不可用。', 'zh-HK': '此貴賓室暫不可用。', ja: 'このラウンジはご利用いただけません。', pt: 'Este lounge não está disponível.',
  },
  propertyDetailError: {
    en: 'We couldn’t load this lounge.', zh: '无法加载此贵宾室。', 'zh-HK': '無法載入此貴賓室。', ja: 'このラウンジを読み込めませんでした。', pt: 'Não foi possível carregar este lounge.',
  },
};

/**
 * Where the site folder sits in the current page's path: its index among the path's segments, or
 * -1 outside a site folder. On Edge Delivery the site folder comes first (/en-uk/...); on AEM
 * Author (/content/ppl-poc/en-uk/...) and in the local workspace preview (/content/en-uk/...) it
 * comes after the /content prefix.
 * @returns {{ segments: string[], index: number }}
 */
function siteFolderPosition() {
  const segments = window.location.pathname.split('/').filter(Boolean).map((s) => s.toLowerCase());
  const limit = segments[0] === 'content' ? 3 : 1;
  const index = segments.slice(0, limit).findIndex((s) => s.replace(/\.html$/, '') in SITES);
  return { segments, index };
}

/**
 * The language site folder of the current page (e.g. `zh-cn`), or '' outside a site folder.
 * @returns {string}
 */
export function getSiteFolder() {
  const { segments, index } = siteFolderPosition();
  return index < 0 ? '' : segments[index].replace(/\.html$/, '');
}

/**
 * The path before the site folder: '' on Edge Delivery, e.g. `/content/ppl-poc` on AEM Author or
 * `/content` in the local workspace preview, so site-wide pages (nav, footer, fragments) are
 * fetched from the same content tree as the page.
 * @returns {string}
 */
export function getSitePrefix() {
  const { segments, index } = siteFolderPosition();
  return index > 0 ? `/${segments.slice(0, index).join('/')}` : '';
}

/**
 * The path of a shared page (`nav`, `footer`) for the current page: its metadata of that name
 * (set per site in the bulk metadata sheet, or on the page), else the one in the page's site
 * folder, else the default site's (/en-uk/nav).
 * @param {string} name `nav` or `footer`
 * @returns {string}
 */
export function getSharedPagePath(name) {
  const authored = getMetadata(name);
  if (authored) return new URL(authored, window.location).pathname;
  return `${getSitePrefix()}/${getSiteFolder() || DEFAULT_SITE}/${name}`;
}

/**
 * The default site's shared page (/en-uk/nav), used when a site has none yet.
 * @param {string} name `nav` or `footer`
 * @returns {string}
 */
export function getDefaultSharedPagePath(name) {
  return `${getSitePrefix()}/${DEFAULT_SITE}/${name}`;
}

/**
 * The language of the current page, as a language tag (e.g. zh-CN).
 * @returns {string}
 */
export function getLanguage() {
  const authored = getMetadata('language').trim();
  if (authored) return authored;
  return SITES[getSiteFolder()] || DEFAULT_LANGUAGE;
}

/**
 * An interface text in the page's language (falls back to its base language, then English), with
 * its `{placeholders}` filled in.
 * @param {string} key e.g. `opensInNewTab`
 * @param {Object<string, string>} [values] e.g. `{ name: 'Kunal Jaiswal' }` for `{name}`
 * @returns {string} '' for an unknown key
 */
export function translate(key, values = {}) {
  const texts = TEXTS[key];
  if (!texts) return '';
  const lang = document.documentElement.lang || getLanguage();
  const base = lang.split('-')[0];
  const text = texts[lang] ?? texts[base] ?? texts[DEFAULT_LANGUAGE];
  return text.replace(/\{(\w+)\}/g, (all, name) => values[name] ?? all);
}
