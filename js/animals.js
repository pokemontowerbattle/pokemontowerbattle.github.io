/*
 * 포켓몬 목록: 이미지 파일명과 게임 내부 오브젝트를 연결하는 단일 관리표입니다.
 *
 *   id     게임 내부 이름 (충돌체 표 js/colliders.js 의 키와 같습니다)
 *   name   화면에 표시할 이름
 *   file   assets/animals/ 안의 이미지 파일명
 *   cry    assets/sounds/cries/ 안의 울음소리 파일명
 *   frame  한 프레임의 한 변(px). 원본은 정사각 프레임이 가로로 이어진 시트이고 첫 프레임을 씁니다.
 *   height 공식 도감에 적힌 키(m)
 *   body   (선택) 도감 키에 해당하는 원본 그림의 길이(px). 없으면 그림 전체 높이입니다.
 *          엎드린 포켓몬은 몸길이, 연기·불꽃·날개·꼬리가 몸보다 높이 솟은 포켓몬은 그것을 뺀 몸 높이를 적습니다.
 *          배율은 js/physics.js 의 PIXELS_PER_METER 하나로 정하며 가로세로 비율은 원본 그대로입니다.
 *   drawHeight (선택) 도감 키 대신 그림 크기에 쓸 키(m)
 *   chance     (선택) 희귀 포켓몬의 등장 확률. 0.01 이면 100번에 한 번꼴입니다.
 *   morph      (선택) true 면 처음 닿은 다른 포켓몬의 모습으로 변신합니다
 *   vanish     (선택) true 면 안착한 뒤 투명해집니다. 보이지 않을 뿐 그 자리에 남아 있습니다
 *   disguise   (선택) true 면 안착할 때까지 무작위로 고른 다른 포켓몬으로 보이다가, 안착하는 순간 제 모습이 됩니다
 *
 * 추가 방법: 이미지를 넣고 한 줄을 추가한 뒤 `python3 tools/build_assets.py` 를 실행하세요.
 */
window.ANIMALS = [
  { id: 'DEDENNE', name: '데덴네', file: 'DEDENNE.png', cry: 'DEDENNE.mp3', frame: 96, height: 0.2, body: 29 },
  { id: 'PIKACHU', name: '피카츄', file: 'PIKACHU.png', cry: 'PIKACHU.mp3', frame: 50, height: 0.4 },
  { id: 'CUBONE', name: '탕구리', file: 'CUBONE.png', cry: 'CUBONE.mp3', frame: 49, height: 0.4 },
  { id: 'GEODUDE', name: '꼬마돌', file: 'GEODUDE.png', cry: 'GEODUDE.mp3', frame: 61, height: 0.4 },
  { id: 'EXEGGCUTE', name: '아라리', file: 'EXEGGCUTE.png', cry: 'EXEGGCUTE.mp3', frame: 55, height: 0.4 },
  { id: 'KRABBY', name: '크랩', file: 'KRABBY.png', cry: 'KRABBY.mp3', frame: 55, height: 0.4, body: 30 },
  { id: 'SWINUB', name: '꾸꾸리', file: 'SWINUB.png', cry: 'SWINUB.mp3', frame: 35, height: 0.4 },
  { id: 'ARON', name: '가보리', file: 'ARON.png', cry: 'ARON.mp3', frame: 32, height: 0.4 },
  { id: 'PIPLUP', name: '팽도리', file: 'PIPLUP.png', cry: 'PIPLUP.mp3', frame: 41, height: 0.4 },
  { id: 'FUECOCO', name: '뜨아거', file: 'FUECOCO.png', cry: 'FUECOCO.mp3', frame: 96, height: 0.4 },
  { id: 'JIGGLYPUFF', name: '푸린', file: 'JIGGLYPUFF.png', cry: 'JIGGLYPUFF.mp3', frame: 49, height: 0.5 },
  { id: 'TORKOAL', name: '코터스', file: 'TORKOAL.png', cry: 'TORKOAL.mp3', frame: 65, height: 0.5, body: 47 },
  { id: 'BIDOOF', name: '비버니', file: 'BIDOOF.png', cry: 'BIDOOF.mp3', frame: 49, height: 0.5 },
  { id: 'CYNDAQUIL', name: '브케인', file: 'CYNDAQUIL.png', cry: 'CYNDAQUIL.mp3', frame: 44, height: 0.5, body: 29 },
  { id: 'LECHONK', name: '맛보돈', file: 'LECHONK.png', cry: 'LECHONK.mp3', frame: 100, height: 0.5, body: 28 },
  { id: 'STUFFUL', name: '포곰곰', file: 'STUFFUL.png', cry: 'STUFFUL.mp3', frame: 55, height: 0.5 },
  { id: 'MUNCHLAX', name: '먹고자', file: 'MUNCHLAX.png', cry: 'MUNCHLAX.mp3', frame: 48, height: 0.6 },
  { id: 'CLEFAIRY', name: '삐삐', file: 'CLEFAIRY.png', cry: 'CLEFAIRY.mp3', frame: 47, height: 0.6 },
  { id: 'SNUBBULL', name: '블루', file: 'SNUBBULL.png', cry: 'SNUBBULL.mp3', frame: 42, height: 0.6 },
  { id: 'BULBASAUR', name: '이상해씨', file: 'BULBASAUR.png', cry: 'BULBASAUR.mp3', frame: 38, height: 0.7 },
  { id: 'PSYDUCK', name: '고라파덕', file: 'PSYDUCK.png', cry: 'PSYDUCK.mp3', frame: 46, height: 0.8 },
  { id: 'SPHEAL', name: '대굴레오', file: 'SPHEAL.png', cry: 'SPHEAL.mp3', frame: 43, height: 0.8 },
  { id: 'SLAKOTH', name: '게을로', file: 'SLAKOTH.png', cry: 'SLAKOTH.mp3', frame: 52, height: 0.8, body: 51 },
  { id: 'HIPPOPOTAS', name: '히포포타스', file: 'HIPPOPOTAS.png', cry: 'HIPPOPOTAS.mp3', frame: 65, height: 0.8, body: 62 },
  { id: 'FLAREON', name: '부스터', file: 'FLAREON.png', cry: 'FLAREON.mp3', frame: 66, height: 0.9 },
  { id: 'IVYSAUR', name: '이상해풀', file: 'IVYSAUR.png', cry: 'IVYSAUR.mp3', frame: 58, height: 1 },
  { id: 'POLIWHIRL', name: '슈륙챙이', file: 'POLIWHIRL.png', cry: 'POLIWHIRL.mp3', frame: 74, height: 1 },
  { id: 'GRAVELER', name: '데구리', file: 'GRAVELER.png', cry: 'GRAVELER.mp3', frame: 71, height: 1 },
  { id: 'RHYHORN', name: '뿔카노', file: 'RHYHORN.png', cry: 'RHYHORN.mp3', frame: 68, height: 1 },
  { id: 'BIBAREL', name: '비버통', file: 'BIBAREL.png', cry: 'BIBAREL.mp3', frame: 71, height: 1 },
  { id: 'NINETALES', name: '나인테일', file: 'NINETALES.png', cry: 'NINETALES.mp3', frame: 76, height: 1.1, body: 63 },
  { id: 'DONPHAN', name: '코리갑', file: 'DONPHAN.png', cry: 'DONPHAN.mp3', frame: 82, height: 1.1 },
  { id: 'CHANSEY', name: '럭키', file: 'CHANSEY.png', cry: 'CHANSEY.mp3', frame: 61, height: 1.1 },
  { id: 'GROTLE', name: '수풀부기', file: 'GROTLE.png', cry: 'GROTLE.mp3', frame: 61, height: 1.1 },
  { id: 'AUDINO', name: '다부니', file: 'AUDINO.png', cry: 'AUDINO.mp3', frame: 52, height: 1.1 },
  { id: 'SLOWPOKE', name: '야돈', file: 'SLOWPOKE.png', cry: 'SLOWPOKE.mp3', frame: 64, height: 1.2, body: 80 },
  { id: 'LICKITUNG', name: '내루미', file: 'LICKITUNG.png', cry: 'LICKITUNG.mp3', frame: 69, height: 1.2 },
  { id: 'MILTANK', name: '밀탱크', file: 'MILTANK.png', cry: 'MILTANK.mp3', frame: 60, height: 1.2 },
  { id: 'CLEFABLE', name: '픽시', file: 'CLEFABLE.png', cry: 'CLEFABLE.mp3', frame: 55, height: 1.3 },
  { id: 'BASTIODON', name: '바리톱스', file: 'BASTIODON.png', cry: 'BASTIODON.mp3', frame: 70, height: 1.3 },
  { id: 'WOBBUFFET', name: '마자용', file: 'WOBBUFFET.png', cry: 'WOBBUFFET.mp3', frame: 57, height: 1.3 },
  { id: 'QUAGSIRE', name: '누오', file: 'QUAGSIRE.png', cry: 'QUAGSIRE.mp3', frame: 69, height: 1.4 },
  { id: 'NIDOKING', name: '니드킹', file: 'NIDOKING.png', cry: 'NIDOKING.mp3', frame: 86, height: 1.4 },
  { id: 'GOLEM', name: '딱구리', file: 'GOLEM.png', cry: 'GOLEM.mp3', frame: 72, height: 1.4 },
  { id: 'CRUSTLE', name: '암팰리스', file: 'CRUSTLE.png', cry: 'CRUSTLE.mp3', frame: 75, height: 1.4 },
  { id: 'GENGAR', name: '팬텀', file: 'GENGAR.png', cry: 'GENGAR.mp3', frame: 79, height: 1.5 },
  { id: 'BLISSEY', name: '해피너스', file: 'BLISSEY.png', cry: 'BLISSEY.mp3', frame: 61, height: 1.5 },
  { id: 'SWAMPERT', name: '대짱이', file: 'SWAMPERT.png', cry: 'SWAMPERT.mp3', frame: 76, height: 1.5, body: 74 },
  { id: 'BLASTOISE', name: '거북왕', file: 'BLASTOISE.png', cry: 'BLASTOISE.mp3', frame: 69, height: 1.6 },
  { id: 'SLOWBRO', name: '야도란', file: 'SLOWBRO.png', cry: 'SLOWBRO.mp3', frame: 63, height: 1.6 },
  { id: 'MACHAMP', name: '괴력몬', file: 'MACHAMP.png', cry: 'MACHAMP.mp3', frame: 76, height: 1.6 },
  { id: 'CHARIZARD', name: '리자몽', file: 'CHARIZARD.png', cry: 'CHARIZARD.mp3', frame: 91, height: 1.7, body: 62 },
  { id: 'ARCANINE', name: '윈디', file: 'ARCANINE.png', cry: 'ARCANINE.mp3', frame: 77, height: 1.9 },
  { id: 'RHYDON', name: '코뿌리', file: 'RHYDON.png', cry: 'RHYDON.mp3', frame: 78, height: 1.9 },
  { id: 'VENUSAUR', name: '이상해꽃', file: 'VENUSAUR.png', cry: 'VENUSAUR.mp3', frame: 86, height: 2 },
  { id: 'SNORLAX', name: '잠만보', file: 'SNORLAX.png', cry: 'SNORLAX.mp3', frame: 75, height: 2.1 },
  { id: 'AGGRON', name: '보스로라', file: 'AGGRON.png', cry: 'AGGRON.mp3', frame: 77, height: 2.1 },
  { id: 'BEWEAR', name: '이븐곰', file: 'BEWEAR.png', cry: 'BEWEAR.mp3', frame: 84, height: 2.1 },
  { id: 'DRAGONITE', name: '망나뇽', file: 'DRAGONITE.png', cry: 'DRAGONITE.mp3', frame: 82, height: 2.2, body: 68 },
  // 처음 닿은 포켓몬으로 변신합니다
  { id: 'DITTO', name: '메타몽', file: 'DITTO.png', cry: 'DITTO.mp3', frame: 47, height: 0.3, morph: true },
  // 안착하면 보이지 않게 됩니다. 충돌은 그대로입니다
  { id: 'KECLEON', name: '켈리몬', file: 'KECLEON.png', cry: 'KECLEON.mp3', frame: 65, height: 1, vanish: true },
  // 안착할 때까지 다른 포켓몬인 척합니다
  { id: 'ZOROARK', name: '조로아크', file: 'ZOROARK.png', cry: 'ZOROARK.mp3', frame: 74, height: 1.6, chance: 0.007, disguise: true },
  // 희귀: 실제 비율이면 너무 커서 drawHeight 크기로 줄여 그립니다
  { id: 'GYARADOS', name: '갸라도스', file: 'GYARADOS.png', cry: 'GYARADOS.mp3', frame: 102, height: 6.5, drawHeight: 2.4, chance: 0.01 },
  { id: 'ONIX', name: '롱스톤', file: 'ONIX.png', cry: 'ONIX.mp3', frame: 74, height: 8.8, drawHeight: 2.7, chance: 0.01 },
  { id: 'WAILORD', name: '고래왕', file: 'WAILORD.png', cry: 'WAILORD.mp3', frame: 103, height: 14.5, drawHeight: 3, chance: 0.005 },
];
