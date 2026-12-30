from __future__ import annotations

from datetime import datetime, timezone

from backend.storage import list_books, save_book


def _ts() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def _build_seed_books() -> list[dict]:
    return [
        {
            "book_id": "atomic_habits_james_clear",
            "title": "Atomic Habits — Thay Đổi Tí Hon, Hiệu Quả Bất Ngờ - James Clear",
            "author": "James Clear",
            "has_bilingual": True,
            "created_at": "2026-12-30T10:00:00+07:00",
            "chapters": [
                {
                    "chapter_id": "ch_01",
                    "title": "Lời nói đầu",
                    "segments": [
                        {
                            "segment_id": "ch_01_seg_01",
                            "short_label": "Phần 1",
                            "title": "Lời nói đầu — Phần 1",
                            "est_minutes": 2,
                            "sentences_orig": [
                                "An easy and proven way to build good habits and break bad ones.",
                                "People think that when you want to change your life, you need to think big.",
                                "But world-renowned habits expert James Clear has discovered another way.",
                                "He knows that real change comes from the compound effect of hundreds of small decisions.",
                                "Doing two push-ups a day, waking up five minutes earlier, or reading just one extra page.",
                                "He calls them atomic habits.",
                                "Tiny changes can create remarkable results when they accumulate over months and years.",
                                "If you get one percent better each day for one year, you will end up thirty-seven times better.",
                                "Conversely, if you get one percent worse each day, you decline nearly down to zero.",
                                "Habits are the compound interest of self-improvement.",
                                "The effects of your habits multiply as you repeat them every single day.",
                                "Success is the product of daily habits, not once-in-a-lifetime transformations.",
                            ],
                            "sentences_vi": [
                                "Một phương pháp dễ dàng và đã được kiểm chứng để xây dựng thói quen tốt và từ bỏ thói quen xấu.",
                                "Mọi người thường cho rằng nếu bạn muốn thay đổi cuộc đời mình, bạn cần phải có những suy nghĩ thật lớn lao.",
                                "Nhưng chuyên gia hàng đầu thế giới về thói quen James Clear đã khám phá ra một cách thức hoàn toàn khác.",
                                "Ông nhận ra rằng sự thay đổi thực sự đến từ hiệu ứng cộng hưởng sâu sắc của hàng trăm quyết định nhỏ bé.",
                                "Đó là thực hiện hai cái chống đẩy mỗi ngày, mỗi sáng thức dậy sớm hơn năm phút, hay đọc thêm chỉ một trang sách.",
                                "Ông gọi chúng là những thói quen nguyên tử.",
                                "Những thay đổi tí hon có thể tạo ra kết quả phi thường khi chúng âm thầm tích lũy qua nhiều tháng năm.",
                                "Nếu bạn tiến bộ hơn một phần trăm mỗi ngày trong suốt một năm, cuối năm bạn sẽ tốt hơn gấp ba mươi bảy lần.",
                                "Ngược lại, nếu mỗi ngày bạn lùi lại một phần trăm, mọi nỗ lực sẽ dần tiệm cận về con số không.",
                                "Thói quen chính là lãi suất kép của quá trình tự hoàn thiện bản thân.",
                                "Tác động của mỗi thói quen sẽ nhân lên gấp bội theo từng lần bạn kiên nhẫn lặp lại nó.",
                                "Thành công là sản phẩm của những thói quen hằng ngày, chứ không phải những bước ngoặt chỉ đến một lần trong đời.",
                            ],
                        },
                        {
                            "segment_id": "ch_01_seg_02",
                            "short_label": "Phần 2",
                            "title": "Lời nói đầu — Phần 2",
                            "est_minutes": 2,
                            "sentences_orig": [
                                "You should be far more concerned with your current trajectory than with your current results.",
                                "Your outcomes are a lagging measure of your habits.",
                                "Your net worth is a lagging measure of your financial habits.",
                                "Your weight is a lagging measure of your eating habits.",
                                "Your knowledge is a lagging measure of your learning habits.",
                                "You get what you repeat.",
                                "Time magnifies the margin between success and failure.",
                                "Good habits make time your ally, while bad habits make time your enemy.",
                                "Breakthrough moments are often the result of many previous actions that built up potential.",
                                "If you find yourself struggling to build a good habit, the problem is rarely you.",
                                "The problem is your system.",
                                "You do not rise to the level of your goals; you fall to the level of your systems.",
                            ],
                            "sentences_vi": [
                                "Bạn nên quan tâm đến quỹ đạo hiện tại của mình hơn là những kết quả đang có trước mắt.",
                                "Kết quả bạn nhận được thực chất chỉ là thước đo có độ trễ của những thói quen bạn đang giữ.",
                                "Tài sản của bạn là kết quả đến sau của những thói quen tài chính hằng ngày.",
                                "Cân nặng của bạn phản ánh những thói quen ăn uống đã diễn ra từ nhiều tuần trước đó.",
                                "Kiến thức của bạn là quả ngọt của những thói quen học hỏi và đọc sách bền bỉ.",
                                "Bạn luôn nhận về đúng những gì mà bạn lặp đi lặp lại mỗi ngày.",
                                "Thời gian sẽ khuếch đại khoảng cách giữa thành công và thất bại một cách lặng lẽ.",
                                "Thói quen tốt biến thời gian thành đồng minh đáng tin cậy, còn thói quen xấu biến thời gian thành đối thủ.",
                                "Những khoảnh khắc bứt phá thường là kết tinh của rất nhiều hành động nhỏ tích tụ tiềm năng trước đó.",
                                "Nếu bạn đang chật vật để xây dựng một thói quen tốt, nguyên nhân hiếm khi nằm ở bản thân bạn.",
                                "Nguyên nhân thực sự nằm ở hệ thống mà bạn đang vận hành.",
                                "Bạn không bao giờ vươn tới tầm của mục tiêu; bạn chỉ rơi xuống ngang tầm của hệ thống bạn xây dựng.",
                            ],
                        },
                    ],
                },
                {
                    "chapter_id": "ch_02",
                    "title": "Chương 1: Sức mạnh đáng kinh ngạc của thói quen nguyên tử",
                    "segments": [
                        {
                            "segment_id": "ch_02_seg_01",
                            "short_label": "Phần 1",
                            "title": "Sức mạnh của thói quen nguyên tử — Phần 1",
                            "est_minutes": 2,
                            "sentences_orig": [
                                "Goals are about the results you want to achieve.",
                                "Systems are about the processes that lead to those results.",
                                "Winners and losers often share the exact same goals.",
                                "Every Olympian wants to win a gold medal, and every candidate wants the job.",
                                "What separated the people who achieved the goal from those who did not was a continuous improvement system.",
                                "If you want better results, forget about setting goals and focus on your system instead.",
                                "When you fall in love with the process rather than the product, you don't have to wait to be happy.",
                                "You can be satisfied anytime your system is running smoothly.",
                                "The purpose of setting goals is to win the game.",
                                "The purpose of building systems is to continue playing the game.",
                            ],
                            "sentences_vi": [
                                "Mục tiêu hướng về những kết quả mà bạn mong muốn đạt được.",
                                "Hệ thống hướng về những quy trình đều đặn dẫn bạn đến kết quả đó.",
                                "Người chiến thắng và người thất bại thường chia sẻ cùng một mục tiêu giống hệt nhau.",
                                "Mọi vận động viên Olympic đều mơ về huy chương vàng, và mọi ứng viên đều mong muốn nhận được công việc.",
                                "Điều tạo nên khác biệt giữa người chạm tới đỉnh cao và người dừng lại chính là hệ thống cải tiến liên tục.",
                                "Nếu muốn kết quả tốt đẹp hơn, hãy tạm gác việc đặt mục tiêu sang một bên và tập trung chăm chút hệ thống của bạn.",
                                "Khi bạn yêu mến cả hành trình thay vì chỉ chờ đợi đích đến, bạn không cần phải trì hoãn niềm vui.",
                                "Bạn có thể cảm thấy hài lòng bất cứ khi nào hệ thống của mình đang vận hành nhịp nhàng.",
                                "Mục đích của việc đặt mục tiêu là để giành chiến thắng trong một ván đấu.",
                                "Còn mục đích của việc xây dựng hệ thống là để bạn có thể tiếp tục cuộc chơi lâu dài và bền vững.",
                            ],
                        },
                    ],
                },
                {
                    "chapter_id": "ch_03",
                    "title": "Chương 2: Cách thói quen định hình bản sắc",
                    "segments": [
                        {
                            "segment_id": "ch_03_seg_01",
                            "short_label": "Phần 1",
                            "title": "Cách thói quen định hình bản sắc — Phần 1",
                            "est_minutes": 2,
                            "sentences_orig": [
                                "The most effective way to change your habits is to focus not on what you want to achieve, but on who you wish to become.",
                                "The goal is not to read a book; the goal is to become a reader.",
                                "The goal is not to run a marathon; the goal is to become a runner.",
                                "Every action you take is a vote for the type of person you wish to become.",
                                "No single instance will transform your beliefs, but as the votes build up, so does the evidence of your new identity.",
                                "You don't need a unanimous vote to win an election; you just need a majority.",
                                "Small habits matter not because they give you immediate results, but because they change your beliefs about yourself.",
                                "Becoming the best version of yourself requires continuously editing and upgrading your beliefs.",
                            ],
                            "sentences_vi": [
                                "Cách hiệu quả nhất để thay đổi thói quen không phải là tập trung vào điều bạn muốn đạt được, mà là vào con người bạn muốn trở thành.",
                                "Mục tiêu không chỉ là đọc xong một cuốn sách, mà là trở thành một người yêu đọc sách.",
                                "Mục tiêu không chỉ là chạy hết một giải marathon, mà là trở thành một người chạy bộ thực thụ.",
                                "Mỗi hành động nhỏ bạn thực hiện hôm nay chính là một lá phiếu bầu cho phiên bản con người bạn trong tương lai.",
                                "Không một khoảnh khắc đơn lẻ nào làm thay đổi ngay niềm tin của bạn, nhưng khi lá phiếu tích lũy dần, bằng chứng về bản sắc mới sẽ hiện rõ.",
                                "Bạn không cần tuyệt đối tất cả lá phiếu để giành chiến thắng, bạn chỉ cần chiếm đa số mỗi ngày.",
                                "Thói quen nhỏ thật sự quan trọng không chỉ vì chúng mang lại kết quả tức thì, mà vì chúng thay đổi niềm tin sâu thẳm của bạn về chính mình.",
                                "Trở thành phiên bản tốt nhất của bản thân đòi hỏi bạn liên tục lắng nghe, điều chỉnh và nâng cấp niềm tin mỗi ngày.",
                            ],
                        },
                        {
                            "segment_id": "ch_03_seg_02",
                            "short_label": "Phần 2",
                            "title": "Bốn quy luật thay đổi hành vi — Tóm lược",
                            "est_minutes": 2,
                            "sentences_orig": [
                                "The process of building a habit can be divided into four simple steps: cue, craving, response, and reward.",
                                "First, make it obvious by designing your environment so good cues are right in front of you.",
                                "Second, make it attractive by pairing a habit you need to do with something you enjoy.",
                                "Third, make it easy by reducing friction and starting with the two-minute rule.",
                                "Fourth, make it satisfying by giving yourself an immediate sense of accomplishment.",
                                "Whenever you want to break a bad habit, simply invert these four laws.",
                                "Make it invisible, make it unattractive, make it difficult, and make it unsatisfying.",
                                "Small, gentle adjustments to your daily environment can quietly transform your entire life.",
                            ],
                            "sentences_vi": [
                                "Quá trình hình thành một thói quen gồm bốn bước đơn giản: tín hiệu, khao khát, phản hồi và phần thưởng.",
                                "Quy luật thứ nhất, hãy khiến nó trở nên rõ ràng bằng cách sắp xếp không gian để tín hiệu tích cực luôn hiện diện trước mắt bạn.",
                                "Quy luật thứ hai, hãy khiến nó trở nên hấp dẫn bằng cách gắn thói quen cần làm với một hoạt động bạn yêu thích.",
                                "Quy luật thứ ba, hãy khiến nó thật dễ dàng bằng cách giảm mọi rào cản và bắt đầu bằng quy tắc hai phút.",
                                "Quy luật thứ tư, hãy khiến nó mang lại cảm giác hài lòng bằng một dấu hiệu ghi nhận thành quả ngay lập tức.",
                                "Bất cứ khi nào muốn từ bỏ một thói quen xấu, bạn chỉ cần đảo ngược lại bốn quy luật ấy.",
                                "Hãy khiến nó vô hình, kém hấp dẫn, khó thực hiện hơn và không còn mang lại sự thỏa mãn tức thời.",
                                "Những tinh chỉnh nhẹ nhàng trong môi trường sống mỗi ngày có thể âm thầm đổi mới toàn bộ cuộc đời bạn.",
                            ],
                        },
                    ],
                },
            ],
        },
        {
            "book_id": "muoi_phan_tram_hanh_phuc_hon",
            "title": "10% Hạnh Phúc Hơn - Dan Harris",
            "author": "Dan Harris",
            "has_bilingual": True,
            "created_at": "2026-12-29T10:00:00+07:00",
            "chapters": [
                {
                    "chapter_id": "ch_01",
                    "title": "Lời nói đầu: Giọng nói ồn ào trong đầu",
                    "segments": [
                        {
                            "segment_id": "ch_01_seg_01",
                            "short_label": "Phần 1",
                            "title": "Lời nói đầu — Phần 1",
                            "est_minutes": 2,
                            "sentences_orig": [
                                "The voice in my head is constantly narrating, judging, and worrying about the future.",
                                "For years I thought that constant anxiety was the price of being ambitious and successful.",
                                "I believed slowing down would make me lose my competitive edge.",
                                "Then one morning, right in the middle of a live news broadcast, I had a panic attack.",
                                "That humbling moment forced me to look honestly at how I was treating my own mind.",
                                "I started searching for a practical way to calm the noise without abandoning the real world.",
                                "To my surprise, the answer was not magic or blind optimism, but simple mindful awareness.",
                                "Just noticing a stressful thought without letting it drive the bus changes everything.",
                            ],
                            "sentences_vi": [
                                "Giọng nói trong đầu tôi liên tục bình luận, phán xét và lo lắng không ngừng về tương lai.",
                                "Suốt nhiều năm, tôi từng tin rằng cảm giác bồn chồn ấy là cái giá phải trả để có được tham vọng và thành công.",
                                "Tôi sợ rằng nếu sống chậm lại, mình sẽ đánh mất sự nhạy bén và lợi thế cạnh tranh.",
                                "Cho đến một buổi sáng, ngay giữa bản tin truyền hình trực tiếp, tôi bất ngờ rơi vào cơn hoảng loạn tột độ.",
                                "Khoảnh khắc khiêm nhường ấy buộc tôi phải nhìn thẳng vào cách mình đang đối xử với chính tâm trí mình.",
                                "Tôi bắt đầu đi tìm một phương pháp thực tế giúp xoa dịu tiếng ồn nội tâm mà vẫn sống trọn giữa đời thực.",
                                "Điều khiến tôi ngạc nhiên là câu trả lời không nằm ở phép màu hay sự lạc quan mù quáng, mà ở sự tỉnh thức giản dị.",
                                "Chỉ cần nhận diện một suy nghĩ căng thẳng mà không để nó cầm lái cuộc đời bạn, mọi thứ sẽ dần thay đổi.",
                            ],
                        },
                        {
                            "segment_id": "ch_01_seg_02",
                            "short_label": "Phần 2",
                            "title": "Lời nói đầu — Phần 2",
                            "est_minutes": 2,
                            "sentences_orig": [
                                "Meditation is not about turning off your thoughts or reaching perpetual bliss.",
                                "It is simply the practice of noticing where your attention goes and gently bringing it back.",
                                "Think of it like doing a single bicep curl for your brain.",
                                "Every time you catch your mind wandering and return to your breath, your focus grows stronger.",
                                "Even five quiet minutes in the morning can add a steady buffer between stimulus and reaction.",
                                "Ten percent happier may sound modest, yet it transforms how we love, work, and listen.",
                                "Calm is not the absence of challenges; it is the quiet strength you carry into them.",
                            ],
                            "sentences_vi": [
                                "Thiền không phải là tắt hết mọi suy nghĩ hay cố gắng đạt đến trạng thái lâng lâng mãi mãi.",
                                "Đó đơn giản là thực hành nhận biết tâm trí mình đang đi đâu và nhẹ nhàng đưa nó quay trở về.",
                                "Hãy hình dung mỗi lần như thế giống hệt một nhịp tập tạ cho cơ bắp chú tâm của não bộ.",
                                "Mỗi khi bạn phát hiện mình đang miên man và quay lại với hơi thở, sức mạnh tập trung của bạn lại lớn thêm một chút.",
                                "Chỉ năm phút tĩnh lặng mỗi sáng cũng tạo ra một khoảng đệm êm ái giữa biến cố và phản ứng của bạn.",
                                "Mười phần trăm hạnh phúc hơn nghe có vẻ khiêm tốn, nhưng lại đủ làm thay đổi cách ta yêu thương, làm việc và lắng nghe.",
                                "Bình an không phải là không có thử thách, mà là nội lực tĩnh tại bạn mang theo khi bước qua thử thách.",
                            ],
                        },
                    ],
                },
                {
                    "chapter_id": "ch_02",
                    "title": "Chương 1: Ba bước thực hành chánh niệm mỗi ngày",
                    "segments": [
                        {
                            "segment_id": "ch_02_seg_01",
                            "short_label": "Phần 1",
                            "title": "Ba bước thực hành — Phần 1",
                            "est_minutes": 2,
                            "sentences_orig": [
                                "Step one: sit comfortably with your back straight and soften your shoulders.",
                                "Step two: feel the natural sensation of your breath moving in and out.",
                                "Step three: when thoughts pull you away, smile gently, note it, and begin again.",
                                "Starting again is not failure; starting again is the entire practice.",
                                "Carry this gentle curiosity into your conversations, your walks, and your meals.",
                                "You will soon notice that a calm mind makes clearer, kinder decisions.",
                            ],
                            "sentences_vi": [
                                "Bước một: ngồi thật thoải mái, giữ lưng thẳng tự nhiên và thả lỏng đôi vai.",
                                "Bước hai: cảm nhận dòng hơi thở tự nhiên đang đi vào và đi ra nơi cơ thể.",
                                "Bước ba: khi suy nghĩ kéo bạn trôi đi, hãy khẽ mỉm cười, nhận biết điều đó và bắt đầu lại từ đầu.",
                                "Bắt đầu lại không phải là thất bại; chính sự quay trở về nhẹ nhàng ấy mới là cốt lõi của thực hành.",
                                "Hãy mang sự chú tâm dịu dàng ấy vào từng cuộc trò chuyện, từng bước dạo bộ và từng bữa ăn hằng ngày.",
                                "Rồi bạn sẽ nhận ra rằng một tâm trí bình yên luôn đưa ra những quyết định sáng suốt và tử tế hơn.",
                            ],
                        },
                    ],
                },
            ],
        },
        {
            "book_id": "an_lac_tung_buoc_chan",
            "title": "An Lạc Từng Bước Chân - Thích Nhất Hạnh",
            "author": "Thích Nhất Hạnh",
            "has_bilingual": False,
            "created_at": "2026-12-28T10:00:00+07:00",
            "chapters": [
                {
                    "chapter_id": "ch_01",
                    "title": "Phần 1: Hơi thở và nụ cười của hiện tại",
                    "segments": [
                        {
                            "segment_id": "ch_01_seg_01",
                            "short_label": "Phần 1",
                            "title": "Hơi thở và nụ cười — Phần 1",
                            "est_minutes": 2,
                            "sentences_orig": [],
                            "sentences_vi": [
                                "Buổi sáng thức dậy, tôi mỉm cười, hai mươi bốn giờ tinh khôi đang mở ra trước mắt.",
                                "Tôi nguyện sống trọn vẹn trong từng phút giây và nhìn cuộc đời bằng đôi mắt của thương yêu.",
                                "Hạnh phúc không phải là một điểm đến xa xôi nằm ở cuối con đường nào đó.",
                                "Hạnh phúc đang có mặt ngay trong hơi thở dịu êm bạn vừa hít vào và thở ra lúc này.",
                                "Khi ta đi bộ, ta thường mải nghĩ đến nơi cần tới mà quên mất rằng mỗi bước chân đều chạm vào mặt đất màu nhiệm.",
                                "Hãy bước đi như thể mỗi bước chân của bạn đang hôn nhẹ lên trái đất bình yên.",
                                "Uống một tách trà ấm, hãy chỉ biết đến tách trà ấm và niềm vui được ngồi yên bên người thân.",
                                "Một giây phút có mặt thật sự có thể chữa lành biết bao mỏi mệt của cả một ngày dài vội vã.",
                            ],
                        },
                        {
                            "segment_id": "ch_01_seg_02",
                            "short_label": "Phần 2",
                            "title": "Nghệ thuật lắng nghe sâu — Phần 2",
                            "est_minutes": 2,
                            "sentences_orig": [],
                            "sentences_vi": [
                                "Món quà quý giá nhất ta có thể tặng cho người mình thương là sự có mặt trọn vẹn.",
                                "Khi ta lắng nghe bằng tất cả trái tim, không ngắt lời, không phán xét, người kia bỗng thấy nhẹ lòng hơn rất nhiều.",
                                "Trong giao tiếp thường ngày, lời nói ái ngữ có sức mạnh tưới tẩm những hạt giống bình an trong tâm hồn.",
                                "Trước khi buông một lời trách móc lúc đang nóng giận, hãy tạm dừng lại và thở sâu ba nhịp.",
                                "Khi tâm ta đã lắng xuống như mặt hồ trong vắt, ta sẽ thấy rõ mình cần nói gì để mang lại sự thấu hiểu.",
                                "Chăm sóc cơn giận của chính mình giống như người mẹ dịu dàng ẵm lấy đứa con đang khóc.",
                                "Bình an bắt đầu từ chính cách ta đối đãi nhẹ nhàng với từng hơi thở của mình hôm nay.",
                            ],
                        },
                    ],
                },
                {
                    "chapter_id": "ch_02",
                    "title": "Phần 2: Tương tức và lòng biết ơn",
                    "segments": [
                        {
                            "segment_id": "ch_02_seg_01",
                            "short_label": "Phần 1",
                            "title": "Tương tức và lòng biết ơn — Phần 1",
                            "est_minutes": 2,
                            "sentences_orig": [],
                            "sentences_vi": [
                                "Nếu bạn là một nhà thơ, bạn sẽ nhìn thấy rõ một đám mây đang trôi trong tờ giấy trắng trước mặt.",
                                "Không có đám mây, sẽ không có cơn mưa; không có cơn mưa, rừng cây không thể lớn lên để làm nên trang sách này.",
                                "Mọi sự sống trên đời đều nương tựa vào nhau một cách kỳ diệu và ấm áp.",
                                "Khi ta nhận ra điều đó, lòng biết ơn tự nhiên nảy nở trước từng bữa cơm, từng giọt nước trong và từng cơn gió mát.",
                                "Sống chậm lại một nhịp không khiến ta thua kém thế giới, mà giúp ta thật sự sống trọn vẹn cuộc đời mình.",
                                "Đêm nay, trước khi khép mắt ngủ, hãy thầm cảm ơn một điều giản dị đã sưởi ấm trái tim bạn trong ngày qua.",
                            ],
                        },
                    ],
                },
            ],
        },
        {
            "book_id": "nghe_thuat_song_tinh_lang",
            "title": "Nghệ Thuật Sống Tĩnh Lặng Và Biết Ơn",
            "author": "Tuyển Tập Tinh Hoa",
            "has_bilingual": True,
            "created_at": "2026-12-27T10:00:00+07:00",
            "chapters": [
                {
                    "chapter_id": "ch_01",
                    "title": "Chương 1: Khoảng lặng giữa những bộn bề",
                    "segments": [
                        {
                            "segment_id": "ch_01_seg_01",
                            "short_label": "Phần 1",
                            "title": "Khoảng lặng giữa những bộn bề — Phần 1",
                            "est_minutes": 2,
                            "sentences_orig": [
                                "In a noisy world, stillness is a rare form of clarity and strength.",
                                "Silence gives our thoughts room to breathe and our hearts room to soften.",
                                "We often mistake constant busyness for meaningful progress.",
                                "Yet the wisest choices almost always arrive during quiet pauses, not frantic rushes.",
                                "Create a gentle ritual every evening to set down unfinished worries until tomorrow.",
                                "Peace grows naturally when you stop fighting the present moment.",
                            ],
                            "sentences_vi": [
                                "Giữa một thế giới đầy tiếng ồn, sự tĩnh lặng là một dạng sáng suốt và nội lực vô cùng quý giá.",
                                "Khoảng lặng cho suy nghĩ của ta không gian để thở và cho trái tim ta thời gian để dịu lại.",
                                "Ta thường nhầm tưởng rằng sự bận rộn triền miên đồng nghĩa với việc mình đang tiến về phía trước.",
                                "Thế nhưng những quyết định sáng suốt nhất lại thường xuất hiện trong phút giây lắng đọng, chứ không phải giữa cơn vội vã.",
                                "Hãy tạo cho mình một nghi thức nhẹ nhàng mỗi tối để gác lại những lo âu chưa kịp giải quyết sang ngày mai.",
                                "Sự bình yên sẽ tự nhiên lớn dần khi bạn thôi chống cự lại khoảnh khắc hiện tại.",
                            ],
                        },
                    ],
                },
                {
                    "chapter_id": "ch_02",
                    "title": "Chương 2: Ba điều nhỏ để biết ơn mỗi tối",
                    "segments": [
                        {
                            "segment_id": "ch_02_seg_01",
                            "short_label": "Phần 1",
                            "title": "Ba điều nhỏ để biết ơn — Phần 1",
                            "est_minutes": 2,
                            "sentences_orig": [
                                "Gratitude turns what we already have into enough.",
                                "Before sleep, recall three small blessings that touched your day.",
                                "It may be a warm cup of morning coffee, a kind message, or the quiet sound of rain.",
                                "What you gently appreciate begins to expand in your awareness.",
                                "May you rest deeply tonight, knowing that tomorrow brings a fresh, hopeful beginning.",
                            ],
                            "sentences_vi": [
                                "Lòng biết ơn biến những điều giản dị ta đang có trở thành vừa đủ và trọn vẹn.",
                                "Trước khi ngủ, hãy khẽ nhớ lại ba niềm vui nhỏ bé đã chạm vào ngày hôm nay của bạn.",
                                "Đó có thể là tách cà phê ấm buổi sáng, một tin nhắn hỏi thăm tử tế hay tiếng mưa êm ngoài hiên nhà.",
                                "Những điều bạn dịu dàng trân trọng sẽ ngày càng lan tỏa rộng hơn trong tâm thức của bạn.",
                                "Chúc bạn đêm nay có một giấc ngủ thật sâu và an lành, để sáng mai đón chào một khởi đầu mới tràn đầy hy vọng.",
                            ],
                        },
                    ],
                },
            ],
        },
    ]


def seed_initial_books_if_empty() -> int:
    """Seed authentic sample books when the local library is empty."""
    if list_books():
        return 0
    seeded = _build_seed_books()
    for book in seeded:
        save_book(book)
    return len(seeded)
