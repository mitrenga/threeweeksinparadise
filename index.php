<?php
  $appName = 'THREE WEEKS IN PARADISE';
  $appDescription = 'Play Three Weeks in Paradise online for free in your browser. Faithful remake of the 1986 ZX Spectrum 48K game by David Perry, no download required.';
  $appPrefix = 'tw';
  // one game, two versions (R-065): the first is the default, the player's
  // choice is in the cookie twPlatform; the Amstrad CPC version is so far
  // the shell only (menu with PLATFORM), its game comes with CPC-M1 on
  $appPlatforms = ['zx', 'cpc'];
  $appNoscript =
    '<h1>Three Weeks in Paradise</h1>'.
    '<p>Three Weeks in Paradise is a 1986 ZX Spectrum 48K game by David Perry, published by Mikro-Gen.</p>'.
    '<p>This is a faithful remake that runs directly in your web browser. '.
    'There is nothing to install and nothing to download — just open the page and play. '.
    'Please enable JavaScript to start the game.</p>'.
    '<p><a href="about">More about Three Weeks in Paradise and this remake</a></p>';
  $appOpenGraph = [
    'image' => 'images/poster.png',
  ];
  $appJsonLd = [
    'genre' => 'Adventure',
    'isBasedOn' => [
      '@type' => 'VideoGame',
      'name' => 'Three Weeks in Paradise',
      'author' => [
        ['@type' => 'Person', 'name' => 'David Perry'],
      ],
      'publisher' => ['@type' => 'Organization', 'name' => 'Mikro-Gen'],
      'datePublished' => '1986',
      'gamePlatform' => 'ZX Spectrum 48K',
    ],
  ];
  require_once 'config/config.php';
  require_once 'app/svision/php/main.php';
