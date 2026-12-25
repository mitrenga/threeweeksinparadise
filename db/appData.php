<?php

class DataCommand {

  // Co se posílá při startu aplikace – všechno vytažené z originálu
  // nástroji v tools/ (data/README.md). Hra má verzi na platformu (R-065):
  // `global` je společný, ostatní soubory jsou v `data/<platforma>/` a jejich
  // klíč tu cestu nese (`zx/tape`) – pod tím klíčem je má aplikace
  // v localStorage a bere si je přes loadDataFiles().
  //
  // - `global`     – výchozí stav hry: životy, startovní místnost a poloha
  //                  (tools/mkglobal.py)
  // - `zx/screen`  – úvod a menu ovládání originálu: proudy tiskové rutiny,
  //                  znaková sada, tabulka řádků (tools/dumpscreen.py)
  // - `zx/tape`    – tři bloky kazety, jak znějí (tools/mktape.py)
  // - `zx/loading` – úvodní obrázek ze začátku turbo bloku a čísla BASICu
  //                  (tools/mktape.py)
  // - `zx/rooms`   – místnosti: seznamy, prvky, znaky, barvy, předměty
  //                  (tools/dumprooms.py)
  // - `zx/sprites` – předměty, Wally, sprity panelu, tabulka řádků
  //                  (tools/dumpsprites.py)
  // - `zx/panel`   – panel: proudy, hladina, jména předmětů
  //                  (tools/dumppanel.py)
  // - `zx/game`    – hlavní smyčka: skripty místností, plošiny, běžící
  //                  texty, hudba, sprity (tools/dumpgame.py)
  // - `zx/sound`   – zvuk: tabulka efektů, 256 bajtů ROM pro šum a úvodní
  //                  hudba (tools/dumpsound.py)
  // - `zx/colours` – barvy spritů po bodech pro COLOURS: NO CLASH (Wally),
  //                  formát editoru spritů svision; upravuje ho /spriteEditor,
  //                  tvar hlídá tools/mkcolours.mjs
  // - `zx/tune128` – úvodní hudba varianty 128K (AY), hraje při COLOURS: TRUE
  //                  (tools/dumptune128.py)
  // - `cpc/screen`  – úvodní obrazovka originálu CPC: proudy tiskové rutiny,
  //                   tabulky, znakové sady, obraz (tools/cpc/dumpscreen.py)
  // - `cpc/tape`    – kazeta CPC: čísla zavaděče, tvar bloků, obrazovky
  //                   firmwaru, obraz (tools/cpc/mktape.py)
  // - `cpc/loading` – úvodní obrázek kazety CPC (tools/cpc/mktape.py)
  // - `cpc/rooms`   – místnosti CPC: seznamy, prvky, znakové sady, předměty
  //                   (tools/cpc/dumprooms.py)
  // - `cpc/sprites` – sprity CPC: předměty, Wally, panel, tabulka řádků
  //                   (tools/cpc/dumpsprites.py)
  // - `cpc/panel`   – panel CPC: proudy, hladina, jména předmětů
  //                   (tools/cpc/dumppanel.py)
  // - `cpc/game`    – hlavní smyčka CPC: skripty místností, plošiny, běžící
  //                   texty, znělka, sprity (tools/cpc/dumpgame.py)
  // - `cpc/sound`   – zvuk CPC: paměť přehrávače hudby, periody not, znělka
  //                   a tři hlasy hudby titulky (tools/cpc/dumpsound.py)
  //
  // Musí tu být **každý** soubor, který si některý model bere přes
  // loadDataFiles(): co tu chybí, není v localStorage a model si to pokaždé
  // stahuje zvlášť (`dataFiles.data`).
  var $files = ['global'];
  var $platformFiles = [
    'zx' => ['zx/screen', 'zx/tape', 'zx/loading', 'zx/rooms', 'zx/sprites', 'zx/panel', 'zx/game', 'zx/sound', 'zx/tune128', 'zx/colours'],
    'cpc' => ['cpc/screen', 'cpc/tape', 'cpc/loading', 'cpc/rooms', 'cpc/sprites', 'cpc/panel', 'cpc/game', 'cpc/sound'],
  ];

  public function execute($postData) {
    $result = [];
    // platformu posílá aplikace (window.appPlatformName); neznámá = první
    // (tělo požadavku je JSON)
    $post = json_decode((string)$postData, true);
    $platform = is_array($post) && isset($post['platform']) ? $post['platform'] : '';
    if (!is_string($platform) || !isset($this->platformFiles[$platform])) {
      $platform = array_key_first($this->platformFiles);
    }
    foreach (array_merge($this->files, $this->platformFiles[$platform]) as $file) {
      $fileName = 'data/'.$file.'.json';
      if (!is_file($fileName)) {
        // optional data files (those a later milestone adds) arrive as null
        $result[$file] = null;
        continue;
      }
      $dataJSON = file_get_contents($fileName);
      try {
        $result[$file] = json_decode($dataJSON, false, 512, JSON_THROW_ON_ERROR);
      }
      catch (\JsonException $exception) {
        $result[$file] = ['error' => ['message' => $exception->getMessage()]];
      }
    }

    // Nejvyšší skóre ze síně slávy. Data hry na databázi nesmějí záviset:
    // když databáze chybí nebo neodpovídá, hra se spustí s nulou (bez toho
    // spadla celá odpověď a aplikace skončila na „Game data could not be
    // loaded", 2026-12-02).
    $result['hiScore'] = 0;
    try {
      $mysqli = new mysqli($GLOBALS['dbHostname'], $GLOBALS['dbUser'], $GLOBALS['dbPassword'], $GLOBALS['dbName']);
      $data = $mysqli->query('SELECT `score` FROM `rg_tw_hallOfFame` ORDER BY `score` DESC LIMIT 1');
      $mysqli->close();
      if ($data && ($row = $data->fetch_object())) {
        $result['hiScore'] = $row->score;
      }
    }
    catch (\Throwable $exception) {
      error_log('appData: hall of fame unavailable: '.$exception->getMessage());
    }

    return $result;
  } // execute

} // class DataCommand
