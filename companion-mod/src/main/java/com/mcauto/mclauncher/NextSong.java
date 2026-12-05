package com.mcauto.mclauncher;

import com.mcauto.mclauncher.mixin.MusicManagerAccessor;
import net.minecraft.client.Minecraft;
import net.minecraft.client.resources.sounds.SimpleSoundInstance;
import net.minecraft.client.resources.sounds.Sound;
import net.minecraft.client.resources.sounds.SoundInstance;
import net.minecraft.client.sounds.MusicManager;
import net.minecraft.client.sounds.SoundManager;
import net.minecraft.client.sounds.WeighedSoundEvents;
import net.minecraft.sounds.Music;
import net.minecraft.sounds.SoundEvent;
import net.minecraft.sounds.SoundSource;
import net.minecraft.util.RandomSource;

/**
 * Stops the song that's playing and starts another one from the list for where the player is.
 * The next song is picked first and then played exactly once, so two songs never play on top of each other.
 */
public final class NextSong {
	private NextSong() {}

	private static final RandomSource RANDOM = RandomSource.create();
	/** Song for the next {@link MusicManager#startPlaying} call (read by MusicManagerMixin). */
	private static Sound pending;
	private static long lastSkip;

	public static void skip() {
		long now = System.currentTimeMillis();
		if (now - lastSkip < 500) return; // fast double clicks: one skip only
		lastSkip = now;

		Minecraft mc = Minecraft.getInstance();
		Music music = mc.getSituationalMusic();
		if (music == null) return;
		MusicManager manager = mc.getMusicManager();

		pending = pick(mc.getSoundManager(), music.sound().value(), currentSong(manager));
		try {
			manager.stopPlaying();
			manager.startPlaying(music);
		} finally {
			pending = null;
		}
	}

	/** A song from the event that isn't the one playing now (if the event has more than one). */
	private static Sound pick(SoundManager sounds, SoundEvent event, String before) {
		WeighedSoundEvents events = sounds.getSoundEvent(event.location());
		if (events == null) return null;
		Sound s = null;
		for (int i = 0; i < 16; i++) {
			s = events.getSound(RANDOM);
			if (s == null || before == null || !String.valueOf(s.getLocation()).equals(before)) break;
		}
		return s;
	}

	private static String currentSong(MusicManager manager) {
		SoundInstance s = ((MusicManagerAccessor) manager).mclauncher$currentMusic();
		return s == null || s.getSound() == null ? null : String.valueOf(s.getSound().getLocation());
	}

	/** Used in place of SimpleSoundInstance.forMusic inside MusicManager.startPlaying. */
	public static SimpleSoundInstance musicInstance(SoundEvent event) {
		Sound pick = pending;
		pending = null;
		return pick == null ? SimpleSoundInstance.forMusic(event) : new Picked(event, pick);
	}

	/** A music instance that always plays the song we chose instead of rolling its own. */
	private static final class Picked extends SimpleSoundInstance {
		private final Sound chosen;

		Picked(SoundEvent event, Sound chosen) {
			super(event.location(), SoundSource.MUSIC, 1.0F, 1.0F, SoundInstance.createUnseededRandom(), false, 0,
					SoundInstance.Attenuation.NONE, 0.0, 0.0, 0.0, true);
			this.chosen = chosen;
		}

		@Override
		public WeighedSoundEvents getOrResolve(SoundManager manager) {
			WeighedSoundEvents events = super.getOrResolve(manager);
			if (events != null) this.sound = chosen;
			return events;
		}
	}
}
