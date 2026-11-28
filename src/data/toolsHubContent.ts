import type { SupportedLocale } from '../i18n/config.ts';

export type RegisteredToolId =
  | 'video_to_mp3'
  | 'split_image'
  | 'tiktok'
  | 'instagram'
  | 'x'
  | 'facebook'
  | 'linkedin';

export interface ToolsHubFaqItem {
  question: string;
  answer: string;
}

export interface ToolsHubRichContent {
  introParagraphs: string[];
  toolDescriptions: Record<RegisteredToolId, string>;
  faqHeading: string;
  faqSubheading: string;
  faqs: ToolsHubFaqItem[];
}

export const TOOLS_HUB_RICH_I18N: Record<SupportedLocale, ToolsHubRichContent> = {
  fr: {
    introParagraphs: [
      'Cette page réunit l’ensemble des utilitaires gratuits conçus par VIDNEX pour les créateurs, community managers et utilisateurs quotidiens. Elle associe deux familles complémentaires : des outils multimédias exécutés à 100 % dans votre navigateur (sans jamais envoyer vos fichiers vers un serveur distant) et des téléchargeurs dédiés aux publications publiques des grands réseaux sociaux.',
      'Aucun compte, aucune extension de navigateur ni installation logicielle ne sont requis. Que vous prépariez une piste audio MP3 ou WAV, une grille photo pour votre profil ou l’archivage d’une vidéo publique librement accessible, chaque outil respecte la qualité d’origine et fonctionne sur mobile comme sur ordinateur.',
    ],
    toolDescriptions: {
      video_to_mp3:
        'Extrayez une piste audio MP3 (128 à 320 kbps) ou WAV PCM non compressée depuis vos fichiers MP4, MOV ou WebM directement dans le navigateur, avec découpe temporelle précise et zéro transfert serveur.',
      split_image:
        'Découpez automatiquement une photo haute résolution en grille 2×2, 3×3 ou format personnalisé pour carrousels et mosaïques sociales, avec aperçu instantané et export PNG, JPG ou archive ZIP locale.',
      tiktok:
        'Enregistrez des vidéos publiques TikTok en MP4 haute définition, récupérez la bande-son MP3 ou M4A originale ou téléchargez les diapositives d’un carrousel photo public en archive ZIP depuis un simple lien.',
      instagram:
        'Téléchargez des Reels publics avec son, des carrousels multi-médias et des publications photo ou vidéo Instagram en qualité d’origine, sans connexion à votre compte et avec prise en charge mobile.',
      x:
        'Récupérez rapidement les vidéos publiques publiées sur X (Twitter) en MP4 HD, convertissez les GIF animés en MP4 compatibles partout et enregistrez les photos haute résolution issues de fils publics.',
      facebook:
        'Téléchargez les vidéos publiques Facebook Watch et les Reels publics au format MP4 en qualité HD ou SD selon la source disponible, directement depuis le navigateur sur smartphone, tablette ou PC.',
      linkedin:
        'Affichez et enregistrez en pleine résolution la photo de profil publique d’un compte LinkedIn au format JPG ou PNG, idéal pour vérifier un visuel professionnel ou archiver une image autorisée.',
    },
    faqHeading: 'Questions fréquentes sur la boîte à outils VIDNEX',
    faqSubheading:
      'Confidentialité du traitement local, formats disponibles et règles d’utilisation des médias publics.',
    faqs: [
      {
        question: 'Mes fichiers vidéo et image sont-ils envoyés sur un serveur ?',
        answer:
          'Non. Les outils Vidéo vers MP3/WAV et Découper une image s’exécutent entièrement en local dans votre navigateur grâce à la Web Audio API et au Canvas HTML5. Vos fichiers restent sur votre appareil et ne sont jamais téléversés.',
      },
      {
        question: 'Quelle est la différence entre les outils locaux et les téléchargeurs ?',
        answer:
          'Les outils locaux transforment vos propres fichiers hors ligne une fois la page chargée. Les téléchargeurs analysent un lien public TikTok, Instagram, X, Facebook ou LinkedIn pour retrouver le flux média public sans stockage permanent.',
      },
      {
        question: 'Puis-je utiliser tous les outils sur iPhone, Android et ordinateur ?',
        answer:
          'Oui. Chaque utilitaire est pensé pour Safari sur iOS, Chrome sur Android ainsi que les navigateurs de bureau récents. Les fichiers téléchargés arrivent dans l’app Fichiers sur iPhone ou le dossier Téléchargements.',
      },
      {
        question: 'Quels contenus sociaux peuvent être téléchargés avec VIDNEX ?',
        answer:
          'Uniquement les publications publiques accessibles sans mot de passe ni contournement. Les comptes privés, contenus restreints ou protégés par DRM sont exclus afin de respecter la vie privée et les droits des créateurs.',
      },
    ],
  },

  en: {
    introParagraphs: [
      'This hub brings together every free utility built by VIDNEX for creators, video editors, social media managers, and everyday users. It combines two focused tool families: 100% browser-local media utilities that process your files directly on your device with zero server uploads, and fast resolvers for saving publicly accessible social media posts.',
      'No account registration, browser extension, or desktop installer is required to get started. Whether you need a clean MP3 or uncompressed WAV audio track, a symmetrical photo grid for your profile feed, or an original-quality backup of a public clip, each tool works smoothly on both mobile and desktop browsers while keeping your workflow fast, private, and predictable.',
    ],
    toolDescriptions: {
      video_to_mp3:
        'Extract crisp MP3 (128 to 320 kbps) or uncompressed WAV PCM audio from local MP4, MOV, or WebM videos inside your browser, with start and end trimming, waveform preview, and zero file uploads to any server.',
      split_image:
        'Slice any high-resolution picture into an exact 2×2, 3×3, or custom row-and-column grid for carousels and profile mosaics, with live preview and instant PNG, JPG, or bundled ZIP export locally.',
      tiktok:
        'Save public TikTok videos in high-definition MP4, extract the original MP3 or M4A soundtrack, or download multi-slide public photo carousels packaged as a single ZIP archive from one link.',
      instagram:
        'Download public Instagram Reels with synchronized audio, multi-item photo or video carousels, and public feed posts in original resolution directly from your browser without logging in.',
      x:
        'Fetch public X (Twitter) videos in clean HD MP4, save animated GIF posts as universally playable MP4 clips, and export full-resolution images attached to publicly visible threads.',
      facebook:
        'Save public Facebook Watch clips and public Reels in standard MP4 with HD or SD quality options depending on the source stream, ready to play offline on smartphones, tablets, or laptops.',
      linkedin:
        'Preview and save publicly visible LinkedIn profile pictures in full original resolution as JPG or PNG files—useful for checking image clarity or archiving authorized professional portraits.',
    },
    faqHeading: 'Frequently asked questions about VIDNEX tools',
    faqSubheading:
      'Local browser privacy, supported output formats, and public media guidelines.',
    faqs: [
      {
        question: 'Are my local video or image files ever uploaded to a server?',
        answer:
          'Never. Both Video to MP3/WAV and Split Image run strictly inside your browser using Web Audio API, lamejs, and HTML5 Canvas. Your personal files stay on your device from start to finish and are never transmitted remotely.',
      },
      {
        question: 'How do browser-local tools differ from public media downloaders?',
        answer:
          'Browser-local tools edit or convert files you already own directly on your hardware without touching a remote server. Public downloaders inspect a publicly accessible link from TikTok, Instagram, X, Facebook, or LinkedIn to retrieve the original stream without storing copies.',
      },
      {
        question: 'Do these utilities work on iPhone, Android, and desktop computers?',
        answer:
          'Yes. Every tool is tested on iOS Safari, Android Chrome, and modern desktop browsers. Saved files go straight to the Files app on iPhone and iPad or the default Downloads folder on Android, Windows, and macOS.',
      },
      {
        question: 'Which social media posts are supported by the downloaders?',
        answer:
          'Only publicly accessible posts that require no login or paywall bypass. Private accounts, restricted stories, and DRM-protected streams are intentionally unsupported to respect user privacy and creator rights.',
      },
    ],
  },

  ar: {
    introParagraphs: [
      'يجمع هذا المركز جميع الأدوات المجانية التي يطورها VIDNEX لصناع المحتوى ومديري الحسابات والمستخدمين يومياً في مكان واحد منظم وسهل الوصول. يضم الموقع فئتين متكاملتين: أدوات معالجة محلية 100% تعمل داخل المتصفح مباشرة دون رفع ملفاتك إلى أي خادم خارجي، وأدوات سريعة لحفظ المنشورات العامة المتاحة للجميع من أبرز الشبكات الاجتماعية.',
      'لا تحتاج إلى إنشاء حساب أو تثبيت تطبيقات إضافية أو إضافات للمتصفح حتى تبدأ العمل فوراً. سواء كنت تريد استخراج ملف صوتي نقي بصيغة MP3 أو WAV، أو تقسيم صورة عالية الدقة إلى شبكة متناسقة لمنشوراتك، أو حفظ مقطع فيديو عام بجودته الأصلية، تعمل كل أداة بسلاسة عالية على الهاتف المحمول والكمبيوتر مع احترام كامل لخصوصية بياناتك.',
    ],
    toolDescriptions: {
      video_to_mp3:
        'استخرج الصوت بصيغة MP3 بجودة 128 إلى 320 كيلوبت أو WAV غير مضغوط من ملفات MP4 وMOV وWebM داخل متصفحك مباشرة، مع إمكانية قص البداية والنهاية ومعاينة الموجة الصوتية ودون رفع أي ملف إلى الخادم.',
      split_image:
        'قسّم أي صورة عالية الدقة تلقائياً إلى شبكة 2×2 أو 3×3 أو أبعاد مخصصة لمنشورات الكاروسيل وشبكات الملف الشخصي، مع معاينة فورية للقطع وتصدير محلي سريع بصيغة PNG أو JPG أو ملف ZIP مضغوط.',
      tiktok:
        'احفظ فيديوهات تيك توك العامة بصيغة MP4 عالية الجودة، أو استخرج المسار الصوتي الأصلي بصيغة MP3 وM4A، أو نزّل جميع صور المنشورات المتعددة العامة داخل أرشيف ZIP واحد من خلال رابط عام فقط.',
      instagram:
        'نزّل مقاطع ريلز العامة مع الصوت المتزامن، والمنشورات المتعددة من الصور والفيديو، ومنشورات إنستغرام العامة بدقتها الأصلية مباشرة عبر المتصفح على الهاتف والكمبيوتر دون الحاجة إلى تسجيل الدخول.',
      x:
        'احفظ الفيديوهات العامة من منصة إكس (تويتر) بصيغة MP4 عالية الدقة، وحوّل صور GIF المتحركة إلى مقاطع MP4 قابلة للتشغيل على كل الأجهزة، مع تنزيل الصور الأصلية المرفقة في التغريدات العامة.',
      facebook:
        'نزّل فيديوهات فيسبوك ووتش العامة ومقاطع ريلز العامة بصيغة MP4 بجودة HD أو SD حسب دقة المصدر المتاحة، لتشغيلها دون إنترنت بسهولة على هواتف أندرويد وآيفون والأجهزة اللوحية والكمبيوتر.',
      linkedin:
        'اعرض الصورة الشخصية العامة لحسابات لينكدإن بالحجم الكامل واحفظها بصيغة JPG أو PNG بجودتها الأصلية دون قص، مما يسهل التحقق من وضوح الصورة المهنية أو أرشفة الصور المصرح بها.',
    },
    faqHeading: 'الأسئلة الشائعة حول أدوات VIDNEX',
    faqSubheading:
      'خصوصية المعالجة المحلية، الصيغ المدعومة، وقواعد استخدام الوسائط العامة.',
    faqs: [
      {
        question: 'هل يتم رفع ملفات الفيديو أو الصور الخاصة بي إلى الخادم؟',
        answer:
          'لا إطلاقاً. تعمل أداتا تحويل الفيديو إلى MP3 وتقسيم الصور محلياً بالكامل داخل متصفحك باستخدام Web Audio API وHTML5 Canvas، فتبقى ملفاتك على جهازك طوال الوقت ولا تُرسل أو تُخزن على أي خادم خارجي.',
      },
      {
        question: 'ما الفرق بين الأدوات المحلية وأدوات تنزيل الوسائط العامة؟',
        answer:
          'الأدوات المحلية تعالج الملفات الموجودة بالفعل على جهازك مباشرة دون رفع أو اتصال بعد التحميل. أما أدوات التنزيل فتحلل رابطاً عاماً من تيك توك أو إنستغرام أو إكس أو فيسبوك أو لينكدإن لاسترجاع الملف العام دون تخزين دائم.',
      },
      {
        question: 'هل تعمل جميع الأدوات على آيفون وأندرويد والكمبيوتر؟',
        answer:
          'نعم. جميع الأدوات مجربة ومتوافقة مع متصفح Safari على آيفون وآيباد وChrome على أندرويد ومتصفحات سطح المكتب الحديثة، وتُحفظ الملفات مباشرة في تطبيق الملفات على iOS أو مجلد التنزيلات الافتراضي.',
      },
      {
        question: 'ما نوع المنشورات التي يمكن تنزيلها عبر VIDNEX؟',
        answer:
          'المنشورات العامة المتاحة للجميع فقط دون تسجيل دخول أو تجاوز لأي قيود. لا يدعم الموقع الحسابات الخاصة أو القصص المقيدة أو المحتوى المحمي بحقوق DRM احتراماً لخصوصية المستخدمين وحقوق صناع المحتوى.',
      },
    ],
  },

  es: {
    introParagraphs: [
      'Este centro reúne todas las utilidades gratuitas de VIDNEX diseñadas para creadores, gestores de redes sociales y usuarios diarios. Combina dos categorías complementarias: herramientas multimedia 100 % locales que procesan archivos directamente en tu navegador sin subir datos a ningún servidor, y descargadores rápidos para publicaciones públicas de las principales plataformas.',
      'No necesitas crear cuenta, instalar programas ni añadir extensiones para empezar. Tanto si buscas extraer audio MP3 o WAV de un vídeo, dividir una foto en cuadrícula para tu perfil o guardar un clip público accesible sin registro, todas las herramientas funcionan en móvil y ordenador manteniendo la calidad original y la privacidad de tus archivos.',
    ],
    toolDescriptions: {
      video_to_mp3:
        'Extrae pistas de audio MP3 (128 a 320 kbps) o WAV PCM sin compresión desde tus archivos MP4, MOV o WebM directamente en el navegador, con recorte de tiempo preciso y cero subidas al servidor.',
      split_image:
        'Divide cualquier imagen en alta resolución en cuadrículas 2×2, 3×3 o personalizadas para carruseles y mosaicos sociales, con vista previa en vivo y exportación local en PNG, JPG o archivo ZIP.',
      tiktok:
        'Guarda vídeos públicos de TikTok en MP4 HD, extrae el audio original en MP3 o M4A o descarga todas las diapositivas de un carrusel público en un solo ZIP desde un enlace.',
      instagram:
        'Descarga Reels públicos de Instagram con sonido sincronizado, carruseles de fotos y vídeos y publicaciones abiertas en calidad original, sin iniciar sesión y listo para usar desde el móvil.',
      x:
        'Obtén vídeos públicos de X (Twitter) en MP4 HD, guarda GIFs animados como clips MP4 compatibles con cualquier reproductor y descarga imágenes completas incluidas en hilos públicos.',
      facebook:
        'Guarda vídeos públicos de Facebook Watch y Reels abiertos en formato MP4 con opciones HD o SD según el origen disponible, preparados para verse sin conexión en teléfono o PC.',
      linkedin:
        'Visualiza y descarga a tamaño completo la foto de perfil pública de LinkedIn en formato JPG o PNG, ideal para comprobar la nitidez de tu retrato profesional o guardar imágenes autorizadas.',
    },
    faqHeading: 'Preguntas frecuentes sobre las herramientas VIDNEX',
    faqSubheading:
      'Privacidad del procesamiento local, formatos compatibles y uso de medios públicos.',
    faqs: [
      {
        question: '¿Se suben mis archivos de vídeo o imagen a algún servidor?',
        answer:
          'No. Tanto Vídeo a MP3/WAV como Dividir imagen funcionan íntegramente en tu navegador mediante Web Audio API y HTML5 Canvas. Tus archivos permanecen siempre en tu dispositivo y nunca salen a servidores externos.',
      },
      {
        question: '¿En qué se diferencian las herramientas locales de los descargadores?',
        answer:
          'Las herramientas locales convierten o recortan tus propios archivos sin enviarlos a la nube. Los descargadores analizan un enlace público de TikTok, Instagram, X, Facebook o LinkedIn sin guardar copias permanentes en el servidor.',
      },
      {
        question: '¿Funcionan en iPhone, Android y navegadores de escritorio?',
        answer:
          'Sí. Todas las utilidades están adaptadas a Safari en iOS, Chrome en Android y navegadores modernos en Windows o macOS. Los archivos se guardan en la app Archivos del iPhone o en Descargas.',
      },
      {
        question: '¿Qué publicaciones sociales admite la plataforma VIDNEX?',
        answer:
          'Únicamente contenidos públicos visibles sin contraseña ni restricciones. Las cuentas privadas, publicaciones bloqueadas y flujos con protección DRM quedan excluidos para respetar la privacidad y los derechos de autor de los creadores.',
      },
    ],
  },

  pt: {
    introParagraphs: [
      'Este hub reúne todos os utilitários gratuitos da VIDNEX criados para criadores de conteúdo, equipes de redes sociais e uso diário. Ele combina duas frentes complementares: ferramentas multimídia 100% locais executadas direto no navegador sem envio de arquivos ao servidor, e downloaders rápidos para publicações públicas das principais redes.',
      'Não é preciso criar conta, instalar programas nem usar extensões para começar. Seja para extrair áudio MP3 ou WAV de um vídeo, fatiar uma foto em grade para o feed ou salvar um clipe público disponível abertamente, cada ferramenta funciona no celular e no computador preservando a qualidade original e a privacidade dos seus arquivos.',
    ],
    toolDescriptions: {
      video_to_mp3:
        'Extraia áudio em MP3 (128 a 320 kbps) ou WAV PCM sem perdas a partir de arquivos MP4, MOV ou WebM direto no navegador, com corte de início e fim e zero upload para servidores.',
      split_image:
        'Divida qualquer imagem em alta resolução em grades 2×2, 3×3 ou personalizadas para carrosséis e mosaicos no perfil, com pré-visualização instantânea e exportação local em PNG, JPG ou pacote ZIP.',
      tiktok:
        'Salve vídeos públicos do TikTok em MP4 HD, extraia a faixa de áudio original em MP3 ou M4A ou baixe todos os slides de um carrossel público reunidos em um arquivo ZIP.',
      instagram:
        'Baixe Reels públicos do Instagram com áudio sincronizado, carrosséis de fotos e vídeos e publicações abertas na resolução original, direto no navegador e sem precisar fazer login.',
      x:
        'Capture vídeos públicos do X (Twitter) em MP4 HD, salve GIFs animados como clipes MP4 compatíveis com qualquer aparelho e baixe imagens em alta resolução de publicações abertas.',
      facebook:
        'Salve vídeos públicos do Facebook Watch e Reels abertos em MP4 com qualidade HD ou SD conforme o arquivo de origem, prontos para assistir offline no smartphone, tablet ou computador.',
      linkedin:
        'Visualize e baixe em tamanho original a foto de perfil pública do LinkedIn em JPG ou PNG, ideal para conferir a nitidez do retrato profissional ou arquivar imagens autorizadas.',
    },
    faqHeading: 'Perguntas frequentes sobre as ferramentas VIDNEX',
    faqSubheading:
      'Privacidade do processamento local, formatos suportados e regras para mídia pública.',
    faqs: [
      {
        question: 'Meus arquivos de vídeo e imagem são enviados para algum servidor?',
        answer:
          'Não. Os recursos Vídeo para MP3/WAV e Dividir imagem rodam 100% localmente no seu navegador via Web Audio API e HTML5 Canvas. Seus arquivos permanecem no seu dispositivo e nunca são transmitidos.',
      },
      {
        question: 'Qual a diferença entre ferramentas locais e downloaders públicos?',
        answer:
          'As ferramentas locais processam arquivos que já estão no seu aparelho sem enviar nada para a nuvem. Já os downloaders analisam um link público do TikTok, Instagram, X, Facebook ou LinkedIn sem armazenamento fixo.',
      },
      {
        question: 'Todas as ferramentas funcionam no iPhone, Android e PC?',
        answer:
          'Sim. Cada utilitário funciona no Safari do iOS, no Chrome do Android e nos navegadores de desktop atuais. Os arquivos salvos vão para o app Arquivos no iPhone ou para a pasta Downloads.',
      },
      {
        question: 'Quais tipos de postagens sociais podem ser baixados no VIDNEX?',
        answer:
          'Apenas conteúdos públicos acessíveis sem login ou desbloqueio. Contas privadas, posts restritos e transmissões protegidas por DRM não são suportados para respeitar a privacidade dos usuários e os direitos autorais.',
      },
    ],
  },

  de: {
    introParagraphs: [
      'Diese Übersicht bündelt alle kostenlosen VIDNEX-Werkzeuge für Creator, Redaktionen, Social-Media-Teams und den täglichen Einsatz an einem klaren Ort. Sie vereint zwei klar getrennte Bereiche: zu 100 % lokale Browser-Tools, die eigene Dateien direkt auf deinem Gerät ganz ohne Server-Upload verarbeiten, sowie schnelle Downloader für öffentlich zugängliche Beiträge großer Plattformen.',
      'Du benötigst weder ein Benutzerkonto noch eine Browser-Erweiterung oder zusätzliche Desktop-Software. Ob du eine saubere MP3- oder WAV-Tonspur aus einem eigenen Video extrahierst, ein hochauflösendes Bild in ein symmetrisches Raster für dein Profil teilst oder einen öffentlichen Clip archivierst – jedes Werkzeug läuft zuverlässig auf Smartphone, Tablet und Computer in Originalqualität.',
      'Alle Werkzeuge folgen festen technischen Standards für Geschwindigkeit, Transparenz und saubere Ausgabeformate. Über die Kategorie-Filter oben wechselst du direkt zwischen Video-, Bild- und Downloader-Tools, ohne lange suchen zu müssen.',
    ],
    toolDescriptions: {
      video_to_mp3:
        'Extrahiere MP3-Audio (128 bis 320 kbps) oder unkomprimiertes WAV PCM aus lokalen MP4-, MOV- oder WebM-Dateien direkt im Browser – inklusive exaktem Zeit-Zuschnitt, Wellenform-Vorschau und ohne jeglichen Datei-Upload auf fremde Server.',
      split_image:
        'Teile hochauflösende Fotos präzise in 2×2-, 3×3- oder frei definierte Raster für Karussells und Profil-Mosaike, mit sofortiger Live-Vorschau und lokalem Export als PNG, JPG oder gesammeltes ZIP-Archiv direkt im Browser.',
      tiktok:
        'Speichere öffentliche TikTok-Videos als klares HD-MP4, extrahiere die originale MP3- oder M4A-Tonspur oder lade alle Bilder eines öffentlichen Foto-Karussells gebündelt als praktische ZIP-Datei über einen einzigen öffentlichen Link.',
      instagram:
        'Lade öffentliche Instagram Reels mit synchronem Ton, mehrteilige Foto- und Video-Karussells sowie offene Feed-Beiträge in voller Originalauflösung direkt im mobilen oder stationären Browser herunter – ganz ohne Anmeldung.',
      x:
        'Speichere öffentliche Videos von X (Twitter) als sauberes HD-MP4, sichere animierte GIF-Posts als überall abspielbare MP4-Clips und exportiere hochauflösende Bilder aus öffentlich sichtbaren Threads ohne Qualitätsverlust.',
      facebook:
        'Lade öffentliche Facebook-Watch-Videos und öffentliche Reels als kompatibles MP4 in HD- oder SD-Qualität je nach Originalquelle herunter – sofort offline abspielbar auf Smartphone, Tablet oder Laptop ohne Zusatz-App.',
      linkedin:
        'Öffne und speichere öffentlich sichtbare LinkedIn-Profilbilder in voller Originalauflösung als JPG oder PNG – praktisch zur Qualitätsprüfung des eigenen Porträts oder zum Archivieren freigegebener Presse- und Profilbilder.',
    },
    faqHeading: 'Häufige Fragen zu den VIDNEX-Tools',
    faqSubheading:
      'Datenschutz bei lokaler Verarbeitung, unterstützte Formate und Regeln für öffentliche Medien.',
    faqs: [
      {
        question: 'Werden meine lokalen Video- oder Bilddateien auf einen Server geladen?',
        answer:
          'Nein. Sowohl Video zu MP3/WAV als auch Bild teilen arbeiten vollständig lokal im Browser mit Web Audio API, lamejs und HTML5 Canvas. Deine Dateien verlassen dein Gerät zu keinem Zeitpunkt und werden nirgends gespeichert.',
      },
      {
        question: 'Worin unterscheiden sich Browser-Tools und Medien-Downloader?',
        answer:
          'Browser-Tools konvertieren oder schneiden eigene Dateien direkt auf deiner Hardware, ganz ohne Internet-Upload. Die Downloader prüfen einen öffentlichen Link von TikTok, Instagram, X, Facebook oder LinkedIn ohne dauerhafte Speicherung auf Servern.',
      },
      {
        question: 'Funktionieren alle Werkzeuge auf iPhone, Android und Desktop?',
        answer:
          'Ja. Alle Tools sind für Safari unter iOS, Chrome unter Android und aktuelle Desktop-Browser optimiert. Gespeicherte Dateien landen direkt in der iPhone-Dateien-App oder im normalen Downloads-Ordner auf Android, Windows und macOS.',
      },
      {
        question: 'Welche Beiträge lassen sich mit den VIDNEX-Downloadern speichern?',
        answer:
          'Ausschließlich öffentlich sichtbare Inhalte ohne Login-Zwang oder Zugangsbeschränkung. Private Profile, eingeschränkte Beiträge sowie DRM-geschützte Streams werden bewusst nicht unterstützt, um Privatsphäre und Urheberrechte zuverlässig zu schützen.',
      },
      {
        question: 'Muss ich für bessere Qualität ein Konto anlegen oder etwas bezahlen?',
        answer:
          'Nein. Alle sieben Werkzeuge im VIDNEX-Hub sind dauerhaft kostenlos, erfordern keine Registrierung und liefern standardmäßig die beste verfügbare Originalqualität sowie frei wählbare lokale Exportparameter wie Bitrate oder Rastergröße.',
      },
    ],
  },

  tr: {
    introParagraphs: [
      'Bu merkez, içerik üreticileri, sosyal medya yöneticileri ve günlük kullanıcılar için VIDNEX tarafından geliştirilen tüm ücretsiz araçları tek bir düzenli sayfada toplar. İki tamamlayıcı grubu birleştirir: dosyalarınızı sunucuya hiç yüklemeden doğrudan tarayıcınızda işleyen %100 yerel araçlar ve büyük ağlardaki herkese açık paylaşımları kaydeden hızlı indiriciler.',
      'Başlamak için hesap oluşturma, tarayıcı eklentisi veya masaüstü kurulumu gerekmez. İster kendi videonuzdan temiz bir MP3 ya da sıkıştırılmamış WAV ses dosyası çıkarın, ister profiliniz için fotoğraf ızgarası hazırlayın ya da herkese açık bir klibi yedekleyin; her araç hem mobilde hem bilgisayarda orijinal kaliteyi koruyarak güvenli ve hızlı çalışır.',
      'Yukarıdaki kategori filtreleri sayesinde video, görsel ve indirici araçları arasında anında geçiş yapabilir, her aracın desteklediği biçimleri ve kullanım alanını tek bakışta karşılaştırabilirsiniz.',
    ],
    toolDescriptions: {
      video_to_mp3:
        'Yerel MP4, MOV veya WebM videolarınızdan doğrudan tarayıcı içinde 128–320 kbps MP3 ya da sıkıştırılmamış WAV PCM ses çıkarın; zaman aralığı kesme, dalga formu önizlemesi ve sıfır sunucu yüklemesi sunar.',
      split_image:
        'Yüksek çözünürlüklü fotoğrafları karuseller ve profil mozaikleri için 2×2, 3×3 veya özel ızgaralara hassas biçimde bölün; anlık canlı önizleme ve yerel PNG, JPG ya da toplu ZIP dışa aktarma sağlar.',
      tiktok:
        'Herkese açık TikTok videolarını yüksek çözünürlüklü MP4 olarak kaydedin, orijinal MP3 veya M4A ses dosyasını çıkarın ya da çoklu fotoğraf karusellerini tek herkese açık bağlantıyla ZIP arşivi olarak indirin.',
      instagram:
        'Herkese açık Instagram Reels videolarını senkronize sesli olarak, çoklu fotoğraf ve video karusellerini ve açık akış gönderilerini hesabınıza giriş yapmadan doğrudan tarayıcınızdan orijinal çözünürlüğünde kaydedin.',
      x:
        'X (Twitter) üzerindeki herkese açık videoları temiz HD MP4 biçiminde indirin, hareketli GIF paylaşımlarını her cihazda sorunsuz açılan MP4 kliplere dönüştürün ve açık gönderilerdeki tam boyutlu fotoğrafları alın.',
      facebook:
        'Herkese açık Facebook Watch videolarını ve açık Reels kliplerini kaynağın sunduğu HD veya SD seçenekleriyle standart MP4 olarak kaydedin; telefon, tablet ve bilgisayarda çevrimdışı izlemeye hemen hazır olur.',
      linkedin:
        'Herkese açık LinkedIn profil fotoğraflarını kırpılmadan tam orijinal çözünürlüğünde görüntüleyin ve JPG veya PNG olarak kaydedin; profesyonel görsel netliğini kontrol etmek veya izinli arşivleme için idealdir.',
    },
    faqHeading: 'VIDNEX araçları hakkında sık sorulan sorular',
    faqSubheading:
      'Yerel tarayıcı gizliliği, desteklenen biçimler ve herkese açık medya kuralları.',
    faqs: [
      {
        question: 'Video veya görsel dosyalarım herhangi bir sunucuya yükleniyor mu?',
        answer:
          'Hayır. Video MP3/WAV dönüştürücü ve Görsel Böl aracı Web Audio API, lamejs ve HTML5 Canvas kullanarak tamamen tarayıcınızda çalışır. Kişisel dosyalarınız cihazınızda kalır ve hiçbir dış sunucuya gönderilmez.',
      },
      {
        question: 'Yerel tarayıcı araçları ile medya indiriciler arasındaki fark nedir?',
        answer:
          'Yerel araçlar cihazınızdaki mevcut dosyaları doğrudan işleyip dışa aktarır. İndiriciler ise TikTok, Instagram, X, Facebook veya LinkedIn üzerindeki herkese açık bir bağlantıyı analiz edip kalıcı depolama yapmadan akışı getirir.',
      },
      {
        question: 'Tüm araçlar iPhone, Android ve bilgisayarda sorunsuz çalışır mı?',
        answer:
          'Evet. Araçlar iOS Safari, Android Chrome ve güncel masaüstü tarayıcılarıyla tam uyumludur. İndirilen dosyalar iPhone ve iPad’de Dosyalar uygulamasına, Android ve bilgisayarda ise İndirilenler klasörüne kaydedilir.',
      },
      {
        question: 'VIDNEX indiricileri hangi sosyal medya içeriklerini destekler?',
        answer:
          'Yalnızca oturum açmadan erişilebilen herkese açık paylaşımlar desteklenir. Gizli hesaplar, kısıtlı gönderiler ve DRM korumalı akışlar kullanıcı gizliliği ve içerik üretici hakları gereği bilinçli olarak kapsam dışındadır.',
      },
      {
        question: 'Yüksek kalite için üyelik açmam veya ücret ödemem gerekiyor mu?',
        answer:
          'Hayır. VIDNEX araç merkezindeki tüm yardımcı programlar tamamen ücretsizdir, kayıt gerektirmez ve hem yerel dışa aktarma ayarlarında hem herkese açık medya indirmelerinde mevcut en iyi kaliteyi doğrudan sunar.',
      },
    ],
  },

  id: {
    introParagraphs: [
      'Pusat ini menghimpun seluruh alat gratis buatan VIDNEX untuk kreator konten, pengelola media sosial, dan pengguna harian dalam satu tempat yang rapi. Tersedia dua kelompok utama: utilitas multimedia 100% lokal yang memproses file langsung di browser tanpa unggahan server, serta pengunduh cepat untuk unggahan media sosial yang bersifat publik.',
      'Tidak perlu membuat akun, memasang aplikasi tambahan, atau menginstal ekstensi browser untuk langsung memakai layanan ini. Baik saat mengekstrak audio MP3 atau WAV, memotong foto menjadi grid profil yang presisi, maupun menyimpan klip publik yang terbuka, setiap alat bekerja mulus di ponsel dan desktop dengan kualitas asli serta privasi terjaga.',
    ],
    toolDescriptions: {
      video_to_mp3:
        'Ekstrak audio MP3 (128 hingga 320 kbps) atau WAV PCM tanpa kompresi dari file lokal MP4, MOV, atau WebM langsung di browser, lengkap dengan pemotong durasi, pratinjau gelombang suara, dan tanpa unggahan ke server.',
      split_image:
        'Potong foto beresolusi tinggi menjadi grid 2×2, 3×3, atau tata letak khusus untuk karusel dan mosaik profil, dengan pratinjau langsung serta ekspor lokal ke PNG, JPG, atau paket ZIP secara instan.',
      tiktok:
        'Simpan video publik TikTok dalam format MP4 HD, ambil trek audio asli MP3 atau M4A, atau unduh seluruh slide karusel foto publik sekaligus dalam satu arsip ZIP hanya dari satu tautan terbuka.',
      instagram:
        'Unduh Reels publik Instagram lengkap dengan suara sinkron, karusel multi-foto atau video, serta unggahan feed terbuka dalam resolusi asli langsung lewat browser ponsel maupun desktop tanpa perlu masuk akun.',
      x:
        'Ambil video publik dari X (Twitter) dalam format MP4 HD, simpan unggahan GIF animasi sebagai klip MP4 yang kompatibel di semua perangkat, dan unduh foto resolusi penuh dari utas publik.',
      facebook:
        'Simpan video publik Facebook Watch dan Reels terbuka dalam format MP4 dengan pilihan kualitas HD atau SD sesuai sumber aslinya, siap diputar secara offline di ponsel, tablet, atau laptop.',
      linkedin:
        'Lihat dan simpan foto profil publik LinkedIn dalam ukuran penuh aslinya sebagai file JPG atau PNG—praktis untuk memeriksa ketajaman potret profesional atau menyimpan gambar yang telah diizinkan.',
    },
    faqHeading: 'Pertanyaan umum tentang pusat alat VIDNEX',
    faqSubheading:
      'Privasi pemrosesan lokal, format keluaran yang didukung, dan aturan media publik.',
    faqs: [
      {
        question: 'Apakah file video atau gambar lokal saya diunggah ke server?',
        answer:
          'Tidak pernah. Alat Video ke MP3/WAV dan Potong Gambar berjalan sepenuhnya secara lokal di browser menggunakan Web Audio API, lamejs, dan HTML5 Canvas. File Anda tetap aman di perangkat sendiri dan tidak dikirim ke mana pun.',
      },
      {
        question: 'Apa bedanya alat lokal di browser dan pengunduh media publik?',
        answer:
          'Alat lokal mengolah file yang sudah ada di perangkat Anda tanpa mengirim data keluar. Pengunduh publik memeriksa tautan terbuka dari TikTok, Instagram, X, Facebook, atau LinkedIn untuk mengambil aliran asli tanpa menyimpan salinan permanen.',
      },
      {
        question: 'Apakah semua alat ini bisa dipakai di iPhone, Android, dan PC?',
        answer:
          'Ya. Setiap utilitas diuji pada Safari di iOS, Chrome di Android, serta browser desktop modern. Hasil unduhan otomatis tersimpan di aplikasi File pada iPhone dan iPad atau folder Unduhan pada perangkat lain.',
      },
      {
        question: 'Konten media sosial apa saja yang didukung pengunduh VIDNEX?',
        answer:
          'Hanya unggahan publik yang dapat diakses tanpa login atau pembatasan. Akun privat, kiriman terbatas, dan aliran berproteksi DRM tidak didukung demi menghormati privasi pengguna serta hak cipta kreator.',
      },
    ],
  },

  it: {
    introParagraphs: [
      'Questo hub riunisce tutti gli strumenti gratuiti realizzati da VIDNEX per creator, social media manager e uso quotidiano in un unico punto ordinato. Combina due categorie complementari: utilità multimediali 100% locali che elaborano i file direttamente nel browser senza caricarli su server esterni, e downloader rapidi per contenuti pubblici dei principali social network.',
      'Non servono registrazione, estensioni né programmi da installare per iniziare subito. Che tu voglia estrarre una traccia MP3 o WAV da un video, dividere un’immagine in griglia per il profilo o salvare un contenuto pubblico accessibile liberamente, ogni strumento funziona su smartphone e computer preservando la qualità originale e la massima riservatezza.',
    ],
    toolDescriptions: {
      video_to_mp3:
        'Estrai tracce audio MP3 (128–320 kbps) o WAV PCM non compresse dai tuoi video MP4, MOV o WebM direttamente nel browser, con taglio preciso di inizio e fine, anteprima della forma d’onda e zero caricamenti sul server.',
      split_image:
        'Dividi qualsiasi immagine ad alta risoluzione in griglie 2×2, 3×3 o personalizzate per caroselli e mosaici social, con anteprima immediata ed esportazione locale in PNG, JPG o archivio ZIP.',
      tiktok:
        'Salva video pubblici di TikTok in MP4 HD, estrai la traccia audio originale in MP3 o M4A oppure scarica tutte le immagini di un carosello pubblico raccolte in un unico file ZIP da un solo link.',
      instagram:
        'Scarica Reel pubblici di Instagram con audio sincronizzato, caroselli di foto o video e post aperti nella risoluzione originale, direttamente dal browser mobile o desktop senza accedere al tuo account.',
      x:
        'Recupera video pubblici da X (Twitter) in MP4 HD, salva le GIF animate come clip MP4 compatibili con ogni dispositivo ed esporta immagini a piena risoluzione allegate a thread pubblici.',
      facebook:
        'Salva video pubblici di Facebook Watch e Reel pubblici in MP4 scegliendo qualità HD o SD in base alla sorgente disponibile, pronti per la riproduzione offline su telefono, tablet o PC.',
      linkedin:
        'Visualizza e scarica a piena risoluzione la foto profilo pubblica di LinkedIn in formato JPG o PNG, utile per verificare la nitidezza del proprio ritratto professionale o archiviare immagini autorizzate.',
    },
    faqHeading: 'Domande frequenti sugli strumenti VIDNEX',
    faqSubheading:
      'Privacy dell’elaborazione locale, formati supportati e regole sui media pubblici.',
    faqs: [
      {
        question: 'I miei file video o immagine vengono caricati su un server?',
        answer:
          'Mai. Gli strumenti Video in MP3/WAV e Dividi immagine girano interamente in locale nel browser tramite Web Audio API, lamejs e HTML5 Canvas. I tuoi file restano sempre sul tuo dispositivo e non vengono inviati in rete.',
      },
      {
        question: 'Che differenza c’è tra strumenti locali e downloader pubblici?',
        answer:
          'Gli strumenti locali elaborano file già presenti sul tuo dispositivo senza alcun upload. I downloader leggono un link pubblico di TikTok, Instagram, X, Facebook o LinkedIn per recuperare il file originale senza archiviare copie.',
      },
      {
        question: 'Tutti gli strumenti funzionano su iPhone, Android e desktop?',
        answer:
          'Sì. Ogni utilità è progettata per Safari su iOS, Chrome su Android e i moderni browser desktop. I file scaricati vengono salvati nell’app File su iPhone e iPad o nella cartella Download.',
      },
      {
        question: 'Quali post social possono essere scaricati con VIDNEX?',
        answer:
          'Solo contenuti pubblici visibili senza accesso né aggiramento di restrizioni. Profili privati, post limitati e flussi protetti da DRM sono esclusi per tutelare privacy degli utenti e diritti dei creator.',
      },
    ],
  },

  ru: {
    introParagraphs: [
      'В этом разделе собраны все бесплатные инструменты VIDNEX для авторов контента, SMM-специалистов и повседневных задач на одной удобной странице. Здесь объединены два направления: полностью локальные браузерные утилиты, обрабатывающие ваши файлы прямо на устройстве без отправки на сервер, и быстрые загрузчики для открытых публичных постов из популярных соцсетей.',
      'Регистрация, расширения для браузера и установка сторонних программ не требуются. Нужно ли извлечь чистую звуковую дорожку MP3 или WAV из видео, нарезать фото в ровную сетку для профиля или сохранить открытый публичный ролик — каждый инструмент стабильно работает на смартфоне и компьютере с сохранением исходного качества и полной приватностью.',
      'С помощью фильтров категорий выше можно сразу перейти к инструментам для видео, изображений или загрузки публичных медиа и выбрать нужный формат за пару секунд.',
    ],
    toolDescriptions: {
      video_to_mp3:
        'Извлекайте аудио в MP3 (128–320 кбит/с) или WAV PCM без сжатия из локальных файлов MP4, MOV и WebM прямо в браузере — с точной обрезкой нужного фрагмента, предпросмотром звуковой волны и без загрузки на сервер.',
      split_image:
        'Разрезайте фотографии высокого разрешения на сетки 2×2, 3×3 или произвольное число частей для каруселей и мозаик профиля с мгновенным предпросмотром и локальным экспортом в PNG, JPG или единый ZIP-архив.',
      tiktok:
        'Сохраняйте публичные видео TikTok в MP4 HD, извлекайте оригинальную дорожку MP3 или M4A либо скачивайте все слайды публичной фото-карусели одним удобным ZIP-архивом по одной открытой ссылке.',
      instagram:
        'Скачивайте публичные Reels из Instagram с синхронным звуком, многослайдовые карусели из фото и видео, а также открытые публикации в исходном качестве прямо в мобильном или настольном браузере без входа в аккаунт.',
      x:
        'Сохраняйте публичные видео из X (Twitter) в формате MP4 HD, преобразуйте анимированные GIF в совместимые MP4-ролики и загружайте фотографии в полном исходном разрешении из открытых публикаций.',
      facebook:
        'Скачивайте публичные видео Facebook Watch и открытые Reels в формате MP4 с выбором качества HD или SD по исходному потоку — удобно для офлайн-просмотра на телефоне, планшете или компьютере.',
      linkedin:
        'Открывайте и сохраняйте публичное фото профиля LinkedIn в полном исходном разрешении в формате JPG или PNG — удобно для проверки чёткости делового портрета или архивирования разрешённых изображений.',
    },
    faqHeading: 'Частые вопросы об инструментах VIDNEX',
    faqSubheading:
      'Конфиденциальность локальной обработки, поддерживаемые форматы и правила работы с публичными медиа.',
    faqs: [
      {
        question: 'Отправляются ли мои видео и фото на сервер при обработке?',
        answer:
          'Нет. Инструменты «Видео в MP3/WAV» и «Нарезка изображений» выполняются полностью локально в браузере с помощью Web Audio API, lamejs и HTML5 Canvas. Ваши файлы не покидают устройство и нигде не сохраняются.',
      },
      {
        question: 'Чем локальные утилиты отличаются от загрузчиков соцсетей?',
        answer:
          'Локальные утилиты обрабатывают файлы, которые уже хранятся на вашем устройстве, без отправки данных в сеть. Загрузчики анализируют публичную ссылку из TikTok, Instagram, X, Facebook или LinkedIn без постоянного хранения копий.',
      },
      {
        question: 'Работают ли все инструменты на iPhone, Android и компьютере?',
        answer:
          'Да. Каждый инструмент адаптирован под Safari на iOS, Chrome на Android и современные настольные браузеры. Файлы сохраняются в приложении «Файлы» на iPhone и iPad или в стандартной папке «Загрузки».',
      },
      {
        question: 'Какие публикации можно скачивать с помощью VIDNEX?',
        answer:
          'Только открытые публичные материалы, доступные без входа в аккаунт и обхода ограничений. Закрытые профили, ограниченные публикации и потоки с защитой DRM не поддерживаются ради соблюдения приватности и авторских прав.',
      },
      {
        question: 'Нужна ли регистрация или подписка для доступа к высокому качеству?',
        answer:
          'Нет. Все семь инструментов в каталоге VIDNEX полностью бесплатны, работают без учётной записи и сразу предоставляют максимальное доступное качество исходника и гибкие локальные настройки экспорта.',
      },
    ],
  },
};

export function getToolsHubRichContent(
  locale: SupportedLocale
): ToolsHubRichContent {
  return TOOLS_HUB_RICH_I18N[locale] || TOOLS_HUB_RICH_I18N.fr;
}
