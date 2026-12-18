<?php

require_once 'app/svision/php/abstractAboutPage.php';

/**
 * The /about page: the story of the original Three Weeks in Paradise and of this remake.
 */
class AboutPage extends AbstractAboutPage {

  protected function aboutData() {
    return [
      'image' => 'images/cover.png',
      'sections' => [
        [
          'heading' => 'The original game (1986)',
          'html' =>
            '<p>Three Weeks in Paradise was written in 1986 for the ZX Spectrum by David Perry and published by '.
            'Mikro-Gen.</p>',
        ],
        [
          'heading' => 'This remake',
          'html' =>
            '<p>This is a faithful remake, rewritten for the web browser rather than emulated, and checked against '.
            'the running original byte for byte. It is a work in progress.</p>'.
            '<p>It runs directly in your browser — nothing to install, nothing to download. Keyboard '.
            '(keys of your own choice), touch controls and gamepads are supported.</p>'.$this->installNote(),
        ],
      ],
      'links' => [],
      'footer' =>
        '<p>An unofficial fan remake. The original game and its artwork belong to their respective owners.</p>',
    ];
  } // aboutData

} // AboutPage
