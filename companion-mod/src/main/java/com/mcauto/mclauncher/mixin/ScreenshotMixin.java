package com.mcauto.mclauncher.mixin;

import com.mcauto.mclauncher.Shots;
import net.minecraft.client.Minecraft;
import net.minecraft.client.Screenshot;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

import java.io.File;

/** Notes F3 / death screen screenshots for McLauncher's gallery (see {@link Shots}). */
@Mixin(Screenshot.class)
abstract class ScreenshotMixin {
	@Inject(method = "grab(Lnet/minecraft/client/Minecraft;Z)V", at = @At("HEAD"))
	private static void mclauncher$taking(Minecraft mc, boolean silent, CallbackInfo ci) {
		Shots.taking(mc);
	}

	@Inject(method = "getFile", at = @At("RETURN"))
	private static void mclauncher$named(File dir, CallbackInfoReturnable<File> cir) {
		Shots.named(cir.getReturnValue());
	}
}
