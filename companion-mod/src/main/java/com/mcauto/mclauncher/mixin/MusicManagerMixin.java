package com.mcauto.mclauncher.mixin;

import com.mcauto.mclauncher.NextSong;
import net.minecraft.client.resources.sounds.SimpleSoundInstance;
import net.minecraft.client.sounds.MusicManager;
import net.minecraft.sounds.SoundEvent;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Redirect;

/** Lets "Next song" choose which song startPlaying plays (vanilla still does the toast and timers). */
@Mixin(MusicManager.class)
abstract class MusicManagerMixin {
	@Redirect(method = "startPlaying", at = @At(value = "INVOKE",
			target = "Lnet/minecraft/client/resources/sounds/SimpleSoundInstance;forMusic(Lnet/minecraft/sounds/SoundEvent;)Lnet/minecraft/client/resources/sounds/SimpleSoundInstance;"))
	private SimpleSoundInstance mclauncher$pickedSong(SoundEvent event) {
		return NextSong.musicInstance(event);
	}
}
