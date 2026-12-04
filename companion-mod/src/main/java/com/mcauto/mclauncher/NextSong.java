package com.mcauto.mclauncher;

import com.mcauto.mclauncher.mixin.MusicManagerAccessor;
import net.minecraft.client.Minecraft;
import net.minecraft.client.resources.sounds.SoundInstance;
import net.minecraft.client.sounds.MusicManager;
import net.minecraft.sounds.Music;

/** Stops the song that's playing and starts another one from the list for where the player is. */
public final class NextSong {
	private NextSong() {}

	public static void skip() {
		Minecraft mc = Minecraft.getInstance();
		Music music = mc.getSituationalMusic();
		if (music == null) return;
		MusicManager manager = mc.getMusicManager();
		String before = current(manager);
		// The game picks at random: try a few times so the same song doesn't come back right away.
		for (int i = 0; i < 6; i++) {
			manager.stopPlaying();
			manager.startPlaying(music);
			String now = current(manager);
			if (now == null || !now.equals(before)) break;
		}
	}

	private static String current(MusicManager manager) {
		SoundInstance s = ((MusicManagerAccessor) manager).mclauncher$currentMusic();
		return s == null || s.getSound() == null ? null : String.valueOf(s.getSound().getLocation());
	}
}
